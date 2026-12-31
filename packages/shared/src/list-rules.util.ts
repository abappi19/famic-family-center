/**
 * Who may make which todo and expense change, checked by the phone that receives it (SUPABASE.md
 * 8.14). The same rules the server's `sync-apply-*.service.ts` ran: any family member for lists and
 * todos; adults for money; an expense or payment changed only by who recorded it or an admin.
 */
export type ListSender = { userId: string; role: 'admin' | 'member' | 'child' };

export type ListChange = {
  entity: string;
  action: 'upsert' | 'delete' | 'restore';
  fields: Record<string, unknown>;
};

/** `row` is the receiver's copy, or null when it has none (then the change creates it). */
export function mayApplyListChange(
  sender: ListSender,
  change: ListChange,
  row: Record<string, unknown> | null,
): boolean {
  const adult = sender.role !== 'child';
  const admin = sender.role === 'admin';
  // Who recorded it: the copy here when there is one, never what the change says about an existing row.
  const recordedByMe = (row ?? change.fields).createdBy === sender.userId;
  switch (change.entity) {
    case 'todoList':
    case 'todo':
      return true;
    case 'recurrence':
      return adult;
    case 'wallet':
      // Entries keep pointing at a wallet, so it is archived rather than removed.
      return adult && change.action !== 'delete';
    case 'expense':
      return adult && (recordedByMe || admin);
    case 'settlement': {
      if (!adult) return false;
      if (change.action === 'delete') return recordedByMe || admin;
      // A recorded payment is never edited.
      if (row) return false;
      const { fromUser, toUser } = change.fields;
      return (recordedByMe || admin) && (admin || [fromUser, toUser].includes(sender.userId));
    }
    default:
      return false;
  }
}

/** A recurring expense's occurrence on a day, the same id on every phone that makes it. */
export const occurrenceId = (recurrenceId: string, day: string) => `rec:${recurrenceId}:${day}`;
