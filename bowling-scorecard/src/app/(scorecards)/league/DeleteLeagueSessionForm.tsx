'use client';

import * as AlertDialog from '@radix-ui/react-alert-dialog';

import { deleteLeagueSession } from './actions';
import styles from './league.module.css';

export function DeleteLeagueSessionForm({ id, dateRange }: { id: string; dateRange: string }) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>
        <button className={styles.deleteButton} type="button">Delete session</button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={styles.dialogOverlay} />
        <AlertDialog.Content className={styles.dialogContent}>
          <AlertDialog.Title>Delete league session?</AlertDialog.Title>
          <AlertDialog.Description>
            Delete the session for {dateRange}? Its scorecards will stay in the Library.
          </AlertDialog.Description>
          <form className={styles.dialogActions} action={deleteLeagueSession}>
            <input type="hidden" name="sessionId" value={id} />
            <AlertDialog.Cancel className={styles.cancelButton}>Cancel</AlertDialog.Cancel>
            <button className={styles.deleteButton} type="submit">Delete session</button>
          </form>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
