'use client';

import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import styles from './SelectField.module.css';

type SelectFieldProps = Pick<ComponentProps<typeof Select.Root>, 'disabled' | 'onValueChange' | 'value'>
  & Pick<ComponentProps<typeof Select.Trigger>, 'aria-label' | 'id' | 'style'>
  & { children: ReactNode; placeholder?: string };

export function SelectField({ children, disabled, onValueChange, value, placeholder, ...triggerProps }: SelectFieldProps) {
  return (
    <Select.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <Select.Trigger {...triggerProps} className={styles.trigger}>
        <span className={styles.value}><Select.Value placeholder={placeholder} /></span>
        <Select.Icon asChild><ChevronDown size={16} aria-hidden /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content position="popper" align="start" sideOffset={4} className={styles.menu}>
          <Select.Viewport className={styles.viewport}>{children}</Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

export function SelectOption({ children, value }: { children: ReactNode; value: string }) {
  return (
    <Select.Item value={value} className={styles.option}>
      <Select.ItemText>{children}</Select.ItemText>
      <Select.ItemIndicator className={styles.check}><Check size={16} aria-hidden /></Select.ItemIndicator>
    </Select.Item>
  );
}
