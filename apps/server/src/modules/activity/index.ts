// Activity module (API_CONTRACT.md §3, UI §4.5): the workspace timeline.
// `actor_id` is an opaque user id (DATA_MODEL.md §12); resolving it to a
// username needs `usersRepo`, since `GET /admin/users` (the only other id→
// username path) is admin-only and a regular team member opening a
// colleague's history has no other way to resolve it. No listing-existence
// check — an unknown id just yields an empty list; `GET /listings/:id`
// (always fetched first by the workspace) is the real 404 gatekeeper.
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  ActivityListResponseSchema,
  personaDaSoggetto,
  proceduraDaSoggetto,
  type ActivityEventView,
} from '@pvp/shared';
import { activityRepo, usersRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';

export interface ActivityModuleDeps {
  db: Firestore;
}

/** A subject's timeline with each actor's username resolved. The subject is a
 *  listing id, or `proc-<id>` for a procedure (modules/procedure). */
export async function timelineWithActors(
  db: Firestore,
  subject: string,
): Promise<ActivityEventView[]> {
  const events = await activityRepo.listByListingId(db, subject);

  const actorIds = [
    ...new Set(events.map((e) => e.actor_id).filter((id): id is string => id !== null)),
  ];
  const actors = await Promise.all(actorIds.map((id) => usersRepo.getById(db, id)));
  const usernameById = new Map(
    actors.filter((u): u is NonNullable<typeof u> => u !== null).map((u) => [u.id, u.username]),
  );

  return events.map((event) => ({
    ...event,
    actor_username: event.actor_id === null ? null : (usernameById.get(event.actor_id) ?? null),
  }));
}

export function registerActivityModule(app: FastifyInstance, deps: ActivityModuleDeps): void {
  const { db } = deps;

  app.get<{ Params: { id: string } }>('/listings/:id/activity', async (req) => {
    // A procedure's or a person's history is served by its own, view-gated
    // route; this one is open to every account and must not become a way
    // around that gate.
    if (proceduraDaSoggetto(req.params.id) !== null || personaDaSoggetto(req.params.id) !== null) {
      throw new ApiError(404, 'errors.common.notFound');
    }
    return ActivityListResponseSchema.parse({
      events: await timelineWithActors(db, req.params.id),
    });
  });
}
