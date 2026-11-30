import { BackendError, httpErrorFormatter } from 'backend-error';
import type { Request, Response } from 'express';
import { deleteMedia, uploadMedia } from '../services/mediaService';

export async function uploadMediaController(req: Request, res: Response): Promise<void> {
   try {
      const data = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!Buffer.isBuffer(data)) throw BackendError.BadRequest('Binary media body required.');
      const path = await uploadMedia(req.headers.authorization, req.get('x-website-id') ?? '',
         req.get('x-media-item-id') ?? '', req.get('content-type') ?? '', data);
      res.status(201).json({ path });
   } catch (error) {
      const err = httpErrorFormatter(error, { trustNativeStatus: false });
      res.status(err.status).json(err.body);
   }
}

export async function deleteMediaController(req: Request, res: Response): Promise<void> {
   try {
      const { path } = req.body ?? {};
      if (typeof path !== 'string' || path.length > 600) throw BackendError.BadRequest('Media path required.');
      await deleteMedia(req.headers.authorization, req.get('x-website-id') ?? '', path);
      res.status(204).send();
   } catch (error) {
      const err = httpErrorFormatter(error, { trustNativeStatus: false });
      res.status(err.status).json(err.body);
   }
}
