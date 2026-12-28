// What was last cut or copied inside the app: an entry or a picture.
//
// A reference and not the thing itself, as in a file manager: it is read when
// it is pasted, and a cut moves nothing until then. It outlives the project it
// came from being closed, which is what carries an entry to another one.

export interface HeldEntry {
  kind: "entry";
  /** The project folder it is in. */
  root: string;
  id: string;
  cut: boolean;
}

interface HeldImage {
  kind: "image";
  path: string;
}

let held: HeldEntry | HeldImage | null = null;

export function hold(what: HeldEntry | HeldImage): void {
  held = what;
}

export function holdNothing(): void {
  held = null;
}

export const cutOrCopiedEntry = (): HeldEntry | null =>
  held?.kind === "entry" ? held : null;

export const copiedImage = (): string | null =>
  held?.kind === "image" ? held.path : null;

export function isCut(root: string, id: string): boolean {
  const entry = cutOrCopiedEntry();
  return !!entry?.cut && entry.root === root && entry.id === id;
}

/** A project's folder was renamed, and what is held may be in it. */
export function projectMoved(from: string, to: string): void {
  if (held?.kind === "entry" && held.root === from) {
    held = { ...held, root: to };
  } else if (held?.kind === "image" && held.path.startsWith(`${from}/`)) {
    held = { ...held, path: to + held.path.slice(from.length) };
  }
}
