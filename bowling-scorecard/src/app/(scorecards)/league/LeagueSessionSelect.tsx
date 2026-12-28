'use client';

import { useRouter } from 'next/navigation';

import styles from './league.module.css';

export function LeagueSessionSelect({ selectedId, options }: {
  selectedId: string;
  options: { id: string; label: string }[];
}) {
  const router = useRouter();

  return (
    <label className={styles.sessionSelect}>
      League session
      <select value={selectedId} onChange={(event) => {
        router.push('/league?session=' + encodeURIComponent(event.target.value));
      }}>
        {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  );
}
