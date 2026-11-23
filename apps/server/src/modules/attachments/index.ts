// Attachments module (API_CONTRACT.md §6). Both ways are mediated entirely by
// the server — the browser never touches Storage directly (SPECIFICATIONS.md
// §11). A download is the API itself reading the blob and serving it to a
// signed-in participant of the attachment's thread: no signed or public link
// exists, so a link copied out of the app opens nothing without a session
// (owner's call, 2026-11-23 — a 15-minute signed URL worked for anyone).
import type { Firestore } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { z } from 'zod';
import { AttachmentDescriptorSchema } from '@pvp/shared';
import { attachmentsRepo, chatRepo } from '../../repositories/index.js';
import { ApiError } from '../../plugins/errorEnvelope.js';
import type { Bucket } from '../../storage.js';

const UploadResponseSchema = z.object({ attachment: AttachmentDescriptorSchema });

export interface AttachmentsModuleDeps {
  db: Firestore;
  bucket: Bucket;
  maxBytes: number;
  allowedTypes: readonly string[];
}

/** `inline` opens in the browser, `attachment` saves. The filename is the
 *  uploader's: quoted ASCII for old clients, RFC 5987 UTF-8 for the rest —
 *  never a raw byte that could break the header. */
export function contentDisposition(modo: 'inline' | 'attachment', nome: string): string {
  const ascii = nome.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'allegato';
  const utf8 = encodeURIComponent(nome).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${modo}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

export async function registerAttachmentsModule(
  app: FastifyInstance,
  deps: AttachmentsModuleDeps,
): Promise<void> {
  const { db, bucket, maxBytes, allowedTypes } = deps;

  await app.register(multipart, { limits: { files: 1, fileSize: maxBytes } });

  app.post<{ Querystring: { listing_id?: string } }>('/attachments', async (req, reply) => {
    const listingId = req.query.listing_id;
    if (!listingId) throw new ApiError(400, 'errors.common.validation');

    const file = await req.file();
    if (!file) throw new ApiError(400, 'errors.common.validation');

    // Checked before size, matching the phase constraint "refused ... before
    // any blob is written" for both keys, in the order a user would want to
    // know about them (wrong kind of file vs. too big).
    if (!allowedTypes.includes(file.mimetype)) {
      throw new ApiError(415, 'errors.attachments.type', { allowed: allowedTypes });
    }

    // `limits.fileSize` above makes `@fastify/multipart` throw its own
    // `RequestFileTooLargeError` (statusCode 413, `throwFileSizeLimit`
    // defaults to true — verified against the real plugin source, not
    // assumed) once the stream is truncated — caught here and translated to
    // this module's own error key; the generic envelope's `keyForStatus`
    // has no 413 case (413 isn't inherently attachment-specific), and
    // `file.file.truncated` alone is checked too as a defensive fallback in
    // case a future config ever sets `throwFileSizeLimit: false`.
    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch (err) {
      if (err instanceof app.multipartErrors.RequestFileTooLargeError) {
        throw new ApiError(413, 'errors.attachments.tooLarge', { maxBytes });
      }
      throw err;
    }
    if (file.file.truncated) {
      throw new ApiError(413, 'errors.attachments.tooLarge', { maxBytes });
    }

    const attachment = await attachmentsRepo.create(db, {
      listing_id: listingId,
      uploader_id: req.user!.id,
      filename: file.filename,
      content_type: file.mimetype,
      size_bytes: buffer.length,
    });

    await bucket
      .file(attachment.storage_path)
      .save(buffer, { contentType: attachment.content_type });

    reply.code(201);
    return UploadResponseSchema.parse({
      attachment: {
        id: attachment.id,
        filename: attachment.filename,
        content_type: attachment.content_type,
        size_bytes: attachment.size_bytes,
      },
    });
  });

  app.get<{ Params: { id: string }; Querystring: { scarica?: string } }>(
    '/attachments/:id/file',
    async (req, reply) => {
      const attachment = await attachmentsRepo.getById(db, req.params.id);
      if (!attachment) throw new ApiError(404, 'errors.common.notFound');

      const thread = await chatRepo.getThread(db, attachment.listing_id);
      if (thread === null || !thread.participant_ids.includes(req.user!.id)) {
        throw new ApiError(403, 'errors.auth.forbidden');
      }

      let contenuto: Buffer;
      try {
        [contenuto] = await bucket.file(attachment.storage_path).download();
      } catch (err) {
        if ((err as { code?: number }).code === 404) {
          throw new ApiError(404, 'errors.common.notFound');
        }
        throw err;
      }
      const modo = req.query.scarica === '1' ? 'attachment' : 'inline';
      // The type was checked against the allowlist on upload; nosniff keeps
      // the browser to it. Never cached — not by the browser, not by the CDN
      // in front (Firebase Hosting caches only what is marked public).
      return reply
        .header('Content-Type', attachment.content_type)
        .header('Content-Disposition', contentDisposition(modo, attachment.filename))
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(contenuto);
    },
  );
}

const DEFAULT_ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

/** Startup sweep (API_CONTRACT.md §6): uploads never claimed by a sent
 *  message, older than a day — deletes both the blob and the metadata doc.
 *  Called once from `app.ts` at boot, not on a route. */
export async function sweepOrphanAttachments(
  db: Firestore,
  bucket: Bucket,
  olderThanMs: number = DEFAULT_ORPHAN_AGE_MS,
): Promise<number> {
  const orphans = await attachmentsRepo.listOrphans(db, olderThanMs);
  for (const orphan of orphans) {
    await bucket.file(orphan.storage_path).delete({ ignoreNotFound: true });
    await attachmentsRepo.deleteDoc(db, orphan.id);
  }
  return orphans.length;
}
