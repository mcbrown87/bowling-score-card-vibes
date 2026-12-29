'use client';

import { useId } from 'react';
import { useRouter } from 'next/navigation';
import { SelectField, SelectOption } from '@/components/SelectField';

import styles from './league.module.css';

export function LeagueSessionSelect({ selectedId, options }: {
  selectedId: string;
  options: { id: string; label: string }[];
}) {
  const router = useRouter();
  const selectId = useId();

  return (
    <div className={styles.sessionSelect}>
      <label htmlFor={selectId}>League session</label>
      <SelectField id={selectId} value={selectedId} onValueChange={(id) => {
        router.push('/league?session=' + encodeURIComponent(id));
      }}>
        {options.map(({ id, label }) => <SelectOption key={id} value={id}>{label}</SelectOption>)}
      </SelectField>
    </div>
  );
}
