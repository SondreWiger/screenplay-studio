// askConfirm(): the app's own confirm dialog from anywhere, as a promise.
//
//   if (!(await askConfirm('Delete this scene?'))) return;
//
// ConfirmHost (mounted in Providers) supplies the dialog. Before it mounts,
// or outside the app shell, it falls back to the browser's confirm.

export interface AskConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'default';
}

type Handler = (opts: AskConfirmOptions) => Promise<boolean>;
let handler: Handler | null = null;

export function setConfirmHandler(h: Handler | null) {
  handler = h;
}

const DANGER = /\b(delete|remove|revoke|cancel|replace|restore|reset|discard|permanently)\b/i;

export function askConfirm(messageOrOpts: string | AskConfirmOptions): Promise<boolean> {
  const opts = typeof messageOrOpts === 'string' ? { message: messageOrOpts } : messageOrOpts;
  if (!handler) return Promise.resolve(typeof window !== 'undefined' && window.confirm(opts.message));
  // A destructive question gets a red button that says what it does.
  const verb = opts.message.match(DANGER)?.[1];
  const label = !verb ? 'Confirm' : /^cancel$/i.test(verb) ? 'Yes, cancel it' : verb[0].toUpperCase() + verb.slice(1).toLowerCase();
  return handler({
    ...opts,
    title: opts.title ?? 'Are you sure?',
    variant: opts.variant ?? (verb ? 'danger' : 'default'),
    confirmLabel: opts.confirmLabel ?? label,
  });
}
