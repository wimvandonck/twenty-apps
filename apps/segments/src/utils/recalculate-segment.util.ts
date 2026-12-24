import { type TwentyApi } from 'src/twenty-client/create-twenty-api';
import { applyConsent } from 'src/utils/apply-consent.util';
import { computeListChanges } from 'src/utils/compute-list-changes.util';
import { evaluateDefinition } from 'src/utils/evaluate-definition.util';
import { parseDefinition } from 'src/utils/parse-definition.util';

export type RecalculateResult = {
  segmentId: string;
  matched?: number;
  added?: number;
  removed?: number;
  skipped?: number;
  failed?: number;
  error?: string;
};

const toIdSet = (value: unknown): Set<string> =>
  new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);

// Calculates one segment and brings its list up to date.
export const recalculateSegment = async (
  api: TwentyApi,
  segmentId: string,
  now: Date = new Date(),
  // isNewList: the segment was just moved to this list, so who matched
  // before says nothing about who was taken off it by hand.
  { isNewList = false }: { isNewList?: boolean } = {},
): Promise<RecalculateResult> => {
  const segment = await api.fetchSegment(segmentId);

  if (!segment) {
    return { segmentId, error: 'Segment not found' };
  }

  try {
    if (!segment.listId) {
      throw new Error('Choose the list the members are kept in');
    }

    const definition = parseDefinition(segment.definition);
    const matched = await evaluateDefinition(definition, api.deps, now);
    const members = await api.fetchListMembers(segment.listId);
    const memberIdsByPerson = new Map(members.map((member) => [member.personId, member.id]));

    const changes = computeListChanges(
      matched,
      isNewList ? new Set() : toIdSet(segment.matchedPersonIds),
      new Set(memberIdsByPerson.keys()),
      segment.mode === 'STATIC',
    );

    const requiredEmailTypeId = await api.fetchRequiredEmailTypeId(segment.listId);
    const consent = applyConsent(
      changes.add,
      requiredEmailTypeId ? await api.fetchConsentedPersonIds(requiredEmailTypeId) : null,
    );

    // Someone who still matches another dynamic segment of this list stays.
    const keptBySibling =
      changes.remove.length > 0 ? await api.fetchSiblingMatchedPersonIds(segment.listId, segment.id) : new Set<string>();
    const remove = changes.remove.filter((id) => !keptBySibling.has(id));

    // One person who cannot be added or removed does not stop the others.
    const failedAdds = new Set<string>();
    const failedRemoves = new Set<string>();

    for (const personId of consent.add) {
      try {
        await api.addListMember(segment.listId, personId);
      } catch (error) {
        failedAdds.add(personId);
        console.error(`Segment ${segment.id}: adding person ${personId} failed`, error);
      }
    }

    for (const personId of remove) {
      const memberId = memberIdsByPerson.get(personId);

      try {
        if (memberId) {
          await api.removeListMember(memberId);
        }
      } catch (error) {
        failedRemoves.add(personId);
        console.error(`Segment ${segment.id}: removing person ${personId} failed`, error);
      }
    }

    const skipped = new Set(consent.skipped);
    const added = consent.add.length - failedAdds.size;
    const removed = remove.length - failedRemoves.size;
    const failed = failedAdds.size + failedRemoves.size;
    const skippedText = skipped.size > 0 ? `, ${skipped.size} skipped without consent` : '';
    const failedText = failed > 0 ? `, ${failed} failed` : '';

    // People skipped for lack of consent or whose add failed are not
    // remembered as matched, so they join next time. A failed removal stays
    // remembered, so it is tried again.
    const remembered = [...matched].filter((id) => !skipped.has(id) && !failedAdds.has(id));

    await api.updateSegment(segment.id, {
      memberCount: matched.size,
      lastCalculatedAt: now.toISOString(),
      lastResult: `${added} joined, ${removed} left${skippedText}${failedText}`,
      matchedPersonIds: [...remembered, ...failedRemoves].sort(),
    });

    return { segmentId, matched: matched.size, added, removed, skipped: skipped.size, failed };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    await api
      .updateSegment(segment.id, {
        lastCalculatedAt: now.toISOString(),
        lastResult: `Error: ${message}`,
        // The remembered people belong to the old list; the next run starts clean.
        ...(isNewList ? { matchedPersonIds: [] } : {}),
      })
      .catch((saveError: unknown) => console.error(`Segment ${segment.id}: saving the error failed`, saveError));

    return { segmentId, error: message };
  }
};
