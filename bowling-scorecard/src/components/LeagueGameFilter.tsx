'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import type { CSSProperties } from 'react';

import styles from './LeagueGameFilter.module.css';

export type LeagueSessionFilter = {
  id: string;
  label: string;
  startsAt: number;
  endsBefore: number | null;
};

export function LeagueGameFilter({
  id, style, limits, gameLimit, sessions, selected, onLimitChange, onSessionChange
}: {
  id: string;
  style: CSSProperties;
  limits: { label: string; value: number }[];
  gameLimit: number;
  sessions: LeagueSessionFilter[];
  selected: LeagueSessionFilter | undefined;
  onLimitChange: (limit: number) => void;
  onSessionChange: (id: string) => void;
}) {
  const label = selected?.label ?? limits.find(({ value }) => value === gameLimit)?.label;

  return (
    <Menu.Root>
      <Menu.Trigger id={id} className={styles.trigger} style={style}>
        {label}
        <ChevronDown aria-hidden="true" size={16} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={styles.menu} align="start" sideOffset={6}>
          <Menu.RadioGroup value={selected ? '' : String(gameLimit)} onValueChange={(value) => onLimitChange(Number(value))}>
            {limits.map(({ label, value }) => (
              <Menu.RadioItem key={value} value={String(value)} className={styles.item}>
                {label}
                <Menu.ItemIndicator><Check aria-hidden="true" size={16} /></Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          <Menu.Sub>
            <Menu.SubTrigger className={styles.item}>
              League session
              <ChevronRight aria-hidden="true" size={16} />
            </Menu.SubTrigger>
            <Menu.Portal>
              <Menu.SubContent className={styles.menu} sideOffset={4}>
                <Menu.RadioGroup value={selected?.id ?? ''} onValueChange={onSessionChange}>
                  {sessions.map(({ id, label }) => (
                    <Menu.RadioItem key={id} value={id} className={styles.item}>
                      {label}
                      <Menu.ItemIndicator><Check aria-hidden="true" size={16} /></Menu.ItemIndicator>
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.SubContent>
            </Menu.Portal>
          </Menu.Sub>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
