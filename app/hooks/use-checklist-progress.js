'use client';

import { useCallback, useRef, useState } from 'react';
import { normalizeChecklistIds, restoreChecklistId, toggleChecklistId } from '../../lib/checklist-progress.mjs';

export function useChecklistProgress() {
  const [checkedIds, setCheckedIds] = useState([]);
  const [savingIds, setSavingIds] = useState([]);
  const checkedRef = useRef([]);
  const savingRef = useRef(new Set());
  const generationRef = useRef(0);

  const replace = useCallback((nextIds) => {
    const normalized = normalizeChecklistIds(nextIds);
    generationRef.current += 1;
    checkedRef.current = normalized;
    setCheckedIds(normalized);
  }, []);

  const toggle = useCallback(async (taskId, persist) => {
    if (typeof taskId !== 'string' || !taskId.trim()) return { skipped: true };
    if (savingRef.current.has(taskId)) return { skipped: true };

    const wasChecked = checkedRef.current.includes(taskId);
    const next = toggleChecklistId(checkedRef.current, taskId);
    checkedRef.current = next;
    setCheckedIds(next);

    if (typeof persist !== 'function') {
      return { skipped: false, persisted: false, checked: !wasChecked };
    }

    const generation = generationRef.current;
    savingRef.current.add(taskId);
    setSavingIds([...savingRef.current]);

    try {
      await persist(!wasChecked);
      return { skipped: false, persisted: true, checked: !wasChecked };
    } catch (error) {
      // Do not let an old request overwrite a checklist loaded for another account.
      if (generation === generationRef.current) {
        const restored = restoreChecklistId(checkedRef.current, taskId, wasChecked);
        checkedRef.current = restored;
        setCheckedIds(restored);
      }
      throw error;
    } finally {
      savingRef.current.delete(taskId);
      setSavingIds([...savingRef.current]);
    }
  }, []);

  return { checkedIds, savingIds, replace, toggle };
}
