import { config } from './config.js';

/**
 * Reads a multipart form: text fields plus an optional "photo" file.
 * Returns { fields, photoBuffer }, or null after sending an error reply.
 */
export async function readForm(request, reply) {
  const fields = {};
  let photoBuffer = null;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (part.fieldname === 'photo' && !photoBuffer) photoBuffer = await part.toBuffer();
        else part.file.resume();
      } else {
        fields[part.fieldname] = part.value;
      }
    }
  } catch (err) {
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') {
      reply.code(413).send({ error: `That photo is too large. Use one under ${config.maxUploadMb} MB.` });
      return null;
    }
    if (err.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      reply.code(400).send({ error: 'Send the form as multipart/form-data.' });
      return null;
    }
    throw err;
  }
  return { fields, photoBuffer: photoBuffer?.length ? photoBuffer : null };
}
