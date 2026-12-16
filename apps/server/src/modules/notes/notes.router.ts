import { Router, Request, Response } from 'express';
import { deleteUserNote, listUserNotes, saveUserNote } from './notes.service';

export const notesRouter = Router();

function resolveUserId(req: Request): string {
  const authReq = req as Request & { user?: { id?: string; sub?: string } };
  return authReq.user?.id ?? authReq.user?.sub ?? 'anonymous-sandbox';
}

notesRouter.get('/', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const archived = req.query.archived === 'true' ? true : req.query.archived === 'false' ? false : undefined;
    const notes = await listUserNotes(userId, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      symbol: typeof req.query.symbol === 'string' ? req.query.symbol : undefined,
      archived
    });
    res.json({ ok: true, notes });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

notesRouter.post('/', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const note = await saveUserNote(userId, req.body ?? {});
    res.status(201).json({ ok: true, note });
  } catch (err) {
    const msg = (err as Error).message;
    res.status(msg === 'FORBIDDEN_NOTE_ACCESS' ? 403 : 400).json({ ok: false, error: msg });
  }
});

notesRouter.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const note = await saveUserNote(userId, { ...(req.body ?? {}), id: String(req.params.id) });
    res.json({ ok: true, note });
  } catch (err) {
    const msg = (err as Error).message;
    res.status(msg === 'FORBIDDEN_NOTE_ACCESS' ? 403 : 400).json({ ok: false, error: msg });
  }
});

notesRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    await deleteUserNote(userId, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message;
    res.status(msg === 'FORBIDDEN_NOTE_ACCESS' ? 403 : 400).json({ ok: false, error: msg });
  }
});
