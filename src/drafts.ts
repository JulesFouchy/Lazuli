// New entries nothing has been put in yet.
//
// "New entry" opens the form without touching the disk: the folder is made by
// the first thing worth keeping, a note or a picture, or by "Create entry", so
// a form closed as it was opened leaves nothing behind.
//
// A draft stands in for its entry until a scan has found the real one. From
// then on disk is the only authority, as it is for every other entry.

import type { Entry, Project } from "./api";
import { createEntry, draftEntry } from "./api";

export interface Draft {
  /** What the form is drawn from, holding the latest note and date asked for. */
  entry: Entry;
  /** The write that made it a real entry, or null while there has been none. */
  written: Promise<void> | null;
  /** How many times pictures were put in it, the writes under way included. */
  pictures: number;
  /** Whether "Create entry" asked for it, which makes even an empty one kept. */
  asked: boolean;
}

const drafts = new Map<string, Draft>();

/** Start a new entry, returning its id. Nothing is written. */
export async function startDraft(): Promise<string> {
  const { id, date } = await draftEntry();
  drafts.set(id, {
    entry: {
      id,
      text: "",
      image: null,
      images: [],
      journal_date: date,
      // Only a card shows it, and a draft has none.
      day_number: 0,
      author: null,
      conflict: null,
    },
    written: null,
    pictures: 0,
    asked: false,
  });
  return id;
}

export const draftOf = (id: string): Draft | undefined => drafts.get(id);

/**
 * Make sure an entry is on disk, before writing into it.
 *
 * Does nothing for anything but a draft, the project's cover (null) included.
 */
export async function ensureWritten(id: string | null): Promise<void> {
  const draft = id === null ? undefined : drafts.get(id);
  if (!draft) return;
  draft.written ??= createEntry(draft.entry.id, draft.entry.journal_date).catch(
    (err) => {
      // So that the next save tries again.
      draft.written = null;
      throw err;
    },
  );
  await draft.written;
}

/** Put pictures into an entry, or the cover, making sure it is on disk first. */
export async function withPicture<Saved>(
  id: string | null,
  save: () => Promise<Saved>,
): Promise<Saved> {
  const draft = id === null ? undefined : drafts.get(id);
  // Counted before the write: a form closed in the middle of one must not take
  // the entry for an empty one.
  if (draft) draft.pictures += 1;
  try {
    await ensureWritten(id);
    return await save();
  } catch (err) {
    if (draft) draft.pictures -= 1;
    throw err;
  }
}

/** Let go of the drafts a scan has found on disk. */
export function forgetWritten(project: Project): void {
  if (drafts.size === 0) return;
  for (const entry of project.entries) drafts.delete(entry.id);
}
