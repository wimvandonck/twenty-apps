import { type TwentyApi } from 'src/twenty-client/create-twenty-api';
import { applyConsent } from 'src/utils/apply-consent.util';
import { computeListChanges } from 'src/utils/compute-list-changes.util';
import { evaluateDefinition } from 'src/utils/evaluate-definition.util';
import { isRateLimited, isTransientError } from 'src/utils/is-rate-limited.util';
import { belongsToOtherList, readMatchedPeople } from 'src/utils/matched-people.util';
import { parseDefinition } from 'src/utils/parse-definition.util';

const BATCH_SIZE = 60;

export type RecalculateResult = {
  segmentId: string;
  matched?: number;
  added?: number;
  removed?: number;
  skipped?: number;
  failed?: number;
  waiting?: number;
  error?: string;
  // The same calculation can succeed a little later.
  isTransient?: boolean;
};

// Calculates one segment and brings its list up to date.
export const recalculateSegment = async (
  api: TwentyApi,
  segmentId: string,
  now: Date = new Date(),
  // isNewList: the segment was just moved to this list, so who matched
  // before says nothing about who was taken off it by hand.
  // isContinuing: finishes a static segment that was cut short, so whoever an
  // earlier run added and who left the list since then is not put back.
  {
    isNewList = false,
    isContinuing = false,
    stopWorkAt = Number.POSITIVE_INFINITY,
    clock = Date.now,
  }: { isNewList?: boolean; isContinuing?: boolean; stopWorkAt?: number; clock?: () => number } = {},
): Promise<RecalculateResult> => {
  const segment = await api.fetchSegment(segmentId);

  if (!segment) {
    return { segmentId, error: 'Segment not found' };
  }

  const isStatic = segment.mode === 'STATIC';
  const before = readMatchedPeople(segment.matchedPersonIds);
  // The stored list also tells when an earlier run after a change of list
  // could not even begin.
  const startsOver = isNewList || belongsToOtherList(before, segment.listId) || (isStatic && !isContinuing);
  const matchedPeople = (personIds: string[]) => ({ listId: segment.listId, personIds });

  try {
    // Who matched before belongs to the old list, and a static segment is
    // unfinished until everyone is on the list. Saved first, so a run that is
    // cut off goes on from here.
    if (startsOver || isStatic) {
      await api.updateSegment(segment.id, {
        ...(startsOver ? { matchedPersonIds: matchedPeople([]) } : {}),
        ...(isStatic ? { lastCalculatedAt: null } : {}),
      });
    }

    if (!segment.listId) {
      throw new Error('Choose the list the members are kept in');
    }

    const definition = parseDefinition(segment.definition);
    const matched = await evaluateDefinition(definition, api.deps, now);
    const members = await api.fetchListMembers(segment.listId);
    const memberIdsByPerson = new Map(members.map((member) => [member.personId, member.id]));

    const changes = computeListChanges(
      matched,
      new Set(startsOver ? [] : before.personIds),
      new Set(memberIdsByPerson.keys()),
      isStatic,
    );

    const requiredEmailTypeId = await api.fetchRequiredEmailTypeId(segment.listId);
    const consented = requiredEmailTypeId ? await api.fetchConsentedPersonIds(requiredEmailTypeId) : null;
    const consent = applyConsent(changes.add, consented);

    // Someone who still matches another dynamic segment of this list stays.
    const keptBySibling =
      changes.remove.length > 0 ? await api.fetchSiblingMatchedPersonIds(segment.listId, segment.id) : new Set<string>();
    const remove = changes.remove.filter((id) => !keptBySibling.has(id));

    // One person who cannot be added or removed does not stop the others.
    // Who is still waiting when time or Twenty's rate limit runs out follows
    // in the next run.
    const failedAdds = new Set<string>();
    const failedRemoves = new Set<string>();
    const waitingAdds = new Set(consent.add);
    const waitingRemoves = new Set(remove);
    let isStopped = false;
    const attempt = async (action: () => Promise<unknown>, onFailure: (error: unknown) => unknown) => {
      try {
        await action();
      } catch (error) {
        if (isRateLimited(error)) {
          isStopped = true;
        } else {
          await onFailure(error);
        }
      }
    };
    const canGoOn = () => !isStopped && clock() < stopWorkAt;

    // Leaving goes first: someone who no longer matches should not get the next email.
    for (const personId of remove) {
      if (!canGoOn()) {
        break;
      }

      const memberId = memberIdsByPerson.get(personId);

      await attempt(
        async () => {
          if (memberId) {
            await api.removeListMember(memberId);
          }

          waitingRemoves.delete(personId);
        },
        (error) => {
          if (!isTransientError(error)) {
            waitingRemoves.delete(personId);
            failedRemoves.add(personId);
          }

          console.error(`Segment ${segment.id}: removing person ${personId} failed`, error);
        },
      );
    }

    for (let start = 0; start < consent.add.length && canGoOn(); start += BATCH_SIZE) {
      const batch = consent.add.slice(start, start + BATCH_SIZE);

      await attempt(
        async () => {
          await api.addListMembers(segment.listId as string, batch);
          batch.forEach((personId) => waitingAdds.delete(personId));
        },
        async () => {
          for (const personId of batch) {
            if (!canGoOn()) {
              break;
            }

            await attempt(
              async () => {
                await api.addListMember(segment.listId as string, personId);
                waitingAdds.delete(personId);
              },
              (error) => {
                if (!isTransientError(error)) {
                  waitingAdds.delete(personId);
                  failedAdds.add(personId);
                }

                console.error(`Segment ${segment.id}: adding person ${personId} failed`, error);
              },
            );
          }
        },
      );
    }

        // The Consents app takes someone off the list who withdraws. That is not
    // someone removed by hand: with a new consent the person joins again.
    const leftWithoutConsent = (id: string) => consented !== null && !consented.has(id) && !memberIdsByPerson.has(id);
    const added = consent.add.length - failedAdds.size - waitingAdds.size;
    const removed = remove.length - failedRemoves.size - waitingRemoves.size;
    const failed = failedAdds.size + failedRemoves.size;
    const skippedText = consent.skipped.length > 0 ? `, ${consent.skipped.length} skipped without consent` : '';
    const waiting = waitingAdds.size + waitingRemoves.size;
    const waitingText = waiting > 0 ? `, ${waiting} follow in the next run` : '';
    const failedText = failed > 0 ? `, ${failed} failed` : '';

    // People skipped for lack of consent, or not added yet, are not
    // remembered as matched, so they join next time. Someone not removed yet
    // stays remembered, so it is tried again.
    const remembered = [...matched].filter(
      (id) => !leftWithoutConsent(id) && !failedAdds.has(id) && !waitingAdds.has(id),
    );

    await api.updateSegment(segment.id, {
      memberCount: matched.size,
      // Every 15 minutes a static segment without a date is taken up again.
      lastCalculatedAt: isStatic && waiting > 0 ? null : now.toISOString(),
      lastResult: `${added} joined, ${removed} left${skippedText}${failedText}${waitingText}`,
      matchedPersonIds: matchedPeople([...remembered, ...failedRemoves, ...waitingRemoves].sort()),
    });

    return { segmentId, matched: matched.size, added, removed, skipped: consent.skipped.length, failed, waiting };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    await api
      .updateSegment(segment.id, {
        // A static segment is only calculated again by itself when that can help.
        lastCalculatedAt: isStatic && isTransientError(error) ? null : now.toISOString(),
        lastResult: `Error: ${message}`,
        // The remembered people belong to the old list or definition; the next run starts clean.
        ...(startsOver ? { matchedPersonIds: matchedPeople([]) } : {}),
      })
      .catch((saveError: unknown) => console.error(`Segment ${segment.id}: saving the error failed`, saveError));

    return { segmentId, error: message, ...(isTransientError(error) ? { isTransient: true } : {}) };
  }
};
