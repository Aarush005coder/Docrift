import type { AISuggestion, DocumentBlock, RichTextRun } from '../../types/docupolish';

export interface DiffToken {
  kind: 'equal' | 'add' | 'remove';
  text: string;
}

export function blockPlainText(block: DocumentBlock): string {
  if (block.type === 'bullet_list' || block.type === 'numbered_list') {
    return (block.items || [])
      .map((i) => i.trim())
      .filter(Boolean)
      .join('\n');
  }
  return block.text || '';
}

/**
 * Deterministic word/whitespace LCS diff so users see additions/removals clearly in plain text.
 */
export function computeWordDiff(original: string, replacement: string): DiffToken[] {
  const tokenize = (s: string) => s.match(/\S+|\s+/g) || [];
  const a = tokenize(original);
  const b = tokenize(replacement);

  const m = a.length;
  const n = b.length;
  // Guard huge inputs against O(N*M) memory blowup
  if (m * n > 40_000) {
    return [
      ...(original ? [{ kind: 'remove' as const, text: original }] : []),
      ...(replacement ? [{ kind: 'add' as const, text: replacement }] : []),
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = 1 + dp[i + 1][j + 1];
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      tokens.push({ kind: 'equal', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ kind: 'remove', text: a[i] });
      i++;
    } else {
      tokens.push({ kind: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) tokens.push({ kind: 'remove', text: a[i++] });
  while (j < n) tokens.push({ kind: 'add', text: b[j++] });

  // Merge adjacent tokens of the same kind for crisp accessible DOM rendering
  const merged: DiffToken[] = [];
  for (const tok of tokens) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === tok.kind) {
      prev.text += tok.text;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

export async function sha256BlockHash(block: DocumentBlock): Promise<string> {
  const payload = `${block.type}:${blockPlainText(block)}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return payload;
}

export function detectFormattingSpanWarning(
  block: DocumentBlock,
  originalText: string,
  replacementText: string,
): string | null {
  if (!originalText) return null;
  const fullText = blockPlainText(block);
  const start = fullText.indexOf(originalText);
  if (start === -1) return null;

  const end = start + originalText.length;
  const runs = ((block.meta as { rich_runs?: RichTextRun[] } | undefined)?.rich_runs || []) as RichTextRun[];
  if (runs.length <= 1) return null;

  let cursor = 0;
  let stylesTouched = 0;
  for (const run of runs) {
    const rStart = cursor;
    const rEnd = cursor + run.text.length;
    cursor = rEnd;
    if (rEnd > start && rStart < end) {
      stylesTouched += 1;
    }
  }

  // Compute unchanged prefix/suffix within originalText to check if actual edited span still spans mixed marks
  let prefixLen = 0;
  const minLen = Math.min(originalText.length, replacementText.length);
  while (prefixLen < minLen && originalText[prefixLen] === replacementText[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    originalText[originalText.length - 1 - suffixLen] ===
      replacementText[replacementText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }
  const innerStart = start + prefixLen;
  const innerEnd = end - suffixLen;

  if (innerEnd <= innerStart || stylesTouched <= 1) return null;
  let innerRunCount = 0;
  cursor = 0;
  for (const run of runs) {
    const rStart = cursor;
    const rEnd = cursor + run.text.length;
    cursor = rEnd;
    if (rEnd > innerStart && rStart < innerEnd) {
      innerRunCount += 1;
    }
  }
  if (innerRunCount > 1) {
    return 'This replacement spans text with different inline styles; unchanged text keeps its formatting, while the changed phrase will adopt the first style.';
  }
  return null;
}

function spliceRichRuns(
  runs: RichTextRun[],
  editStart: number,
  editEnd: number,
  insertedText: string,
): RichTextRun[] {
  const out: RichTextRun[] = [];
  let cursor = 0;
  let inserted = false;

  for (const run of runs) {
    const rLen = run.text.length;
    const rStart = cursor;
    const rEnd = cursor + rLen;
    cursor = rEnd;

    if (rEnd <= editStart || rStart >= editEnd) {
      if (!inserted && rStart >= editEnd && insertedText) {
        out.push({ text: insertedText });
        inserted = true;
      }
      out.push({ ...run });
      continue;
    }

    // Left slice outside [editStart, editEnd) retains exact original marks
    if (rStart < editStart) {
      out.push({ ...run, text: run.text.slice(0, editStart - rStart) });
    }
    // Insert replacement once using the styling of the starting run
    if (!inserted) {
      if (insertedText) {
        const { text: _drop, ...styleProps } = run;
        void _drop;
        out.push({ ...styleProps, text: insertedText });
      }
      inserted = true;
    }
    // Right slice outside [editStart, editEnd) retains exact original marks
    if (rEnd > editEnd) {
      out.push({ ...run, text: run.text.slice(editEnd - rStart) });
    }
  }

  if (!inserted && insertedText) {
    out.push({ text: insertedText });
  }

  // Coalesce empty runs cleanly
  return out.filter((r) => r.text.length > 0);
}

export function applySurgicalReplacementToBlock(
  block: DocumentBlock,
  originalText: string,
  replacementText: string,
): { updatedBlock: DocumentBlock; applied: boolean } {
  const full = blockPlainText(block);
  const idx = full.indexOf(originalText);
  if (idx === -1) {
    return { updatedBlock: block, applied: false };
  }

  // Compute common word/char prefix & suffix to minimize edited span cleanly
  let prefixLen = 0;
  const minLen = Math.min(originalText.length, replacementText.length);
  while (prefixLen < minLen && originalText[prefixLen] === replacementText[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    originalText[originalText.length - 1 - suffixLen] ===
      replacementText[replacementText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const editStart = idx + prefixLen;
  const editEnd = idx + originalText.length - suffixLen;
  const innerReplacement = replacementText.slice(prefixLen, replacementText.length - suffixLen);
  const nextFull = full.slice(0, editStart) + innerReplacement + full.slice(editEnd);

  if (block.type === 'bullet_list' || block.type === 'numbered_list') {
    const nextItems = nextFull
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      applied: true,
      updatedBlock: {
        ...block,
        items: nextItems,
      },
    };
  }

  const existingMeta = (block.meta || {}) as Record<string, unknown>;
  const existingRuns = Array.isArray(existingMeta.rich_runs)
    ? (existingMeta.rich_runs as RichTextRun[])
    : null;

  let nextMeta = existingMeta;
  if (existingRuns && existingRuns.length > 0) {
    const updatedRuns = spliceRichRuns(existingRuns, editStart, editEnd, innerReplacement);
    nextMeta = {
      ...existingMeta,
      rich_runs: updatedRuns,
    };
  }

  return {
    applied: true,
    updatedBlock: {
      ...block,
      text: nextFull,
      meta: nextMeta,
    },
  };
}

export function applyMultipleSuggestionsSafely(
  blocks: DocumentBlock[],
  suggestions: AISuggestion[],
  liveBlockHashes: Record<string, string>,
): {
  nextBlocks: DocumentBlock[];
  appliedIds: string[];
  skippedIds: string[];
  conflictingIds: string[];
} {
  // Group candidate non-stale, non-needs_input suggestions by block_id
  const blockMap = new Map<string, DocumentBlock>(blocks.map((b) => [b.id, b]));
  const eligibleByBlock = new Map<string, AISuggestion[]>();
  const skippedIds: string[] = [];
  const conflictingIds: string[] = [];
  const appliedIds: string[] = [];

  for (const sug of suggestions) {
    if (sug.status === 'applied' || sug.status === 'ignored' || sug.status === 'stale' || sug.requires_user_information || sug.status === 'needs_input') {
      skippedIds.push(sug.id);
      continue;
    }
    if (sug.change_type === 'add_section' || sug.change_type === 'flag_only') {
      skippedIds.push(sug.id);
      continue;
    }
    const blk = blockMap.get(sug.block_id);
    if (!blk) {
      skippedIds.push(sug.id);
      continue;
    }
    const curHash = liveBlockHashes[sug.block_id];
    const full = blockPlainText(blk);
    if ((curHash && sug.original_block_hash && curHash !== sug.original_block_hash) || !full.includes(sug.original_text)) {
      skippedIds.push(sug.id);
      continue;
    }
    const arr = eligibleByBlock.get(sug.block_id) || [];
    arr.push(sug);
    eligibleByBlock.set(sug.block_id, arr);
  }

  const updatedBlockMap = new Map<string, DocumentBlock>();
  for (const [bid, list] of eligibleByBlock.entries()) {
    let curBlock = blockMap.get(bid)!;
    const fullInitial = blockPlainText(curBlock);
    // Compute exact positions & sort DESCENDING so later positions apply first without shifting earlier offsets
    const positioned = list
      .map((s) => ({
        sug: s,
        start: fullInitial.indexOf(s.original_text),
        end: fullInitial.indexOf(s.original_text) + s.original_text.length,
      }))
      .filter((p) => p.start >= 0)
      .sort((a, b) => b.start - a.start);

    const occupiedSpans: Array<{ start: number; end: number }> = [];
    for (const item of positioned) {
      const overlaps = occupiedSpans.some(
        (sp) => item.start < sp.end && item.end > sp.start,
      );
      if (overlaps) {
        conflictingIds.push(item.sug.id);
        skippedIds.push(item.sug.id);
        continue;
      }
      const replacement = item.sug.edited_by_user && item.sug.edited_text
        ? item.sug.edited_text
        : item.sug.suggested_text;
      if (!replacement && item.sug.change_type !== 'delete') {
        skippedIds.push(item.sug.id);
        continue;
      }
      const res = applySurgicalReplacementToBlock(curBlock, item.sug.original_text, replacement);
      if (res.applied) {
        curBlock = res.updatedBlock;
        occupiedSpans.push({ start: item.start, end: item.end });
        appliedIds.push(item.sug.id);
      } else {
        skippedIds.push(item.sug.id);
      }
    }
    updatedBlockMap.set(bid, curBlock);
  }

  const nextBlocks = blocks.map((b) => updatedBlockMap.get(b.id) || b);
  return { nextBlocks, appliedIds, skippedIds, conflictingIds };
}
