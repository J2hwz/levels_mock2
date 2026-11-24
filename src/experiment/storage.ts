import type { Session } from '../log/session';

export function backupKey(session: Session): string {
  const h = session.logger.header;
  return `levels-sandbox-${h.seed}-${h.started_at}`;
}

/**
 * The data file: the main session's log, plus one ordinary log per tutorial step and per generalisation task (each
 * replayable on its own).
 */
export function dataFile(session: Session, tasks: Session[] = [], tutorial: Session[] = []): unknown {
  return { ...session.toJSON(), tutorial: tutorial.map((t) => t.toJSON()), generalisation: tasks.map((t) => t.toJSON()) };
}

/** Best-effort backup into localStorage. Returns false if storage is unavailable or full. */
export function saveBackup(session: Session, tasks: Session[] = [], tutorial: Session[] = []): boolean {
  try {
    localStorage.setItem(backupKey(session), JSON.stringify(dataFile(session, tasks, tutorial)));
    localStorage.setItem('levels-sandbox-last', backupKey(session));
    return true;
  } catch {
    return false;
  }
}

export function fileName(session: Session): string {
  const h = session.logger.header;
  const ts = h.started_at.replace(/\.\d+Z$/, 'Z').replace(/[:]/g, '-');
  return `levels-sandbox-${h.seed}-${ts}.json`;
}

export function download(session: Session, tasks: Session[] = [], tutorial: Session[] = []): void {
  const blob = new Blob([JSON.stringify(dataFile(session, tasks, tutorial))], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName(session);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
