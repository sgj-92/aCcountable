import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';

import { DemoButton } from '@/components/demo-button';
import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { Card, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/dates';
import {
  clock,
  MAX_SETS,
  nextSet,
  records,
  setRecords,
  summarise,
  type ExerciseEntry,
  type ExerciseKind,
  type WorkoutExercise,
  type WorkoutSet,
} from '@/lib/workout-logic';

type Field = 'kg' | 'reps' | 'sec' | 'km';
const COLUMNS: Record<ExerciseKind, { field: Field; label: string }[]> = {
  weight: [
    { field: 'kg', label: 'KG' },
    { field: 'reps', label: 'REPS' },
  ],
  reps: [{ field: 'reps', label: 'REPS' }],
  time: [{ field: 'sec', label: 'TIME' }],
  distance: [
    { field: 'km', label: 'KM' },
    { field: 'sec', label: 'TIME' },
  ],
};

const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];

/** A set from last time, short: "40×8", "12", "0:45", "5 km". */
function short(s: WorkoutSet | undefined, kind: ExerciseKind): string {
  if (!s) return '–';
  if (kind === 'weight') return s.kg != null && s.reps != null ? `${s.kg}×${s.reps}` : s.reps != null ? `${s.reps}` : '–';
  if (kind === 'reps') return s.reps != null ? `${s.reps}` : '–';
  if (kind === 'time') return s.sec != null ? clock(s.sec) : '–';
  return s.km != null ? `${s.km} km` : s.sec != null ? clock(s.sec) : '–';
}

const show = (v: number | null | undefined, field: Field) => (v == null ? '' : field === 'sec' ? clock(v) : String(v));

/** "1:30" → 90, "45" → 45, "2.5" (kg/km) → 2.5; null for nothing or nonsense. */
function parse(text: string, field: Field): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  if (field === 'sec') {
    const parts = t.split(':').map(Number);
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
    const sec = parts.reduce((a, p) => a * 60 + p, 0);
    return sec > 0 && sec <= 86400 ? Math.round(sec) : null;
  }
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  if (field === 'reps') return Math.min(1000, Math.round(n));
  return Math.min(field === 'kg' ? 1000 : 500, Math.round(n * 100) / 100);
}

/** A number box that lets you type freely ("42.") and keeps the last good value. */
function Cell({
  value,
  field,
  placeholder,
  editable,
  done,
  label,
  onChange,
}: {
  value: number | null | undefined;
  field: Field;
  placeholder: string;
  editable: boolean;
  done: boolean;
  label: string;
  onChange: (v: number | null) => void;
}) {
  const c = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TextInput
      value={draft ?? show(value, field)}
      onFocus={() => setDraft(show(value, field))}
      onBlur={() => setDraft(null)}
      onChangeText={(t) => {
        setDraft(t);
        onChange(parse(t, field));
      }}
      editable={editable}
      selectTextOnFocus
      placeholder={placeholder}
      placeholderTextColor={c.text3}
      selectionColor={c.accentLine}
      accessibilityLabel={label}
      keyboardType={field === 'sec' ? (Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default') : field === 'reps' ? 'number-pad' : 'decimal-pad'}
      returnKeyType="done"
      maxLength={8}
      style={{
        width: 66,
        height: 38,
        borderRadius: 10,
        backgroundColor: done ? 'transparent' : c.raised,
        color: c.text,
        textAlign: 'center',
        fontSize: 16,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        padding: 0,
      }}
    />
  );
}

/**
 * One exercise in a workout: its name (opens its history), a "?" for a demo, what the coach
 * prescribed, what you did last time, and its sets to fill in and tick off.
 */
export function ExerciseBlock({
  exercise: e,
  history,
  editable,
  onSets,
  onTicked,
  onMenu,
  onNotes,
}: {
  exercise: WorkoutExercise;
  /** Earlier times you did it, newest first. */
  history: ExerciseEntry[];
  editable: boolean;
  onSets: (sets: WorkoutSet[]) => void;
  /** After a set is ticked: all the exercise's sets now, and the records that set beat. */
  onTicked: (sets: WorkoutSet[], records: string[]) => void;
  onMenu: () => void;
  onNotes: (notes: string | null) => void;
}) {
  const c = useTheme();
  const cols = COLUMNS[e.kind];
  const last = history[0];
  const prev = last ? last.sets.filter((s) => s.done && !s.warmup) : [];
  const before = records(history);
  const hasHistory = history.length > 0;

  let working = 0;
  const numbers = e.sets.map((s) => (s.warmup ? 'W' : String(++working)));
  // Records as you go: each set is compared with history and the sets before it.
  const marks: string[][] = [];
  {
    let best = before;
    for (const s of e.sets) {
      const m = setRecords(s, e.kind, best, hasHistory);
      marks.push(m);
      if (s.done && !s.warmup) best = mergeBest(best, s);
    }
  }

  const patch = (i: number, p: Partial<WorkoutSet>) => onSets(e.sets.map((s, j) => (j === i ? { ...s, ...p } : s)));

  function tick(i: number) {
    const s = e.sets[i];
    if (s.done) return patch(i, { done: false });
    const p = prev[i - e.sets.slice(0, i).filter((x) => x.warmup).length];
    const filled: WorkoutSet = { ...s, done: true };
    for (const { field } of cols) if (filled[field] == null && p?.[field] != null) filled[field] = p[field];
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = e.sets.map((x, j) => (j === i ? filled : x));
    onSets(next);
    let best = before;
    for (const x of next.slice(0, i)) if (x.done && !x.warmup) best = mergeBest(best, x);
    onTicked(next, setRecords(filled, e.kind, best, hasHistory));
  }

  function setMenu(i: number) {
    const s = e.sets[i];
    showMenu(
      [
        { label: s.warmup ? 'Make it a working set' : 'Make it a warm-up set', onPress: () => patch(i, { warmup: !s.warmup }) },
        {
          label: s.rpe != null ? `RPE ${s.rpe} · change` : 'Add how hard it was (RPE)',
          onPress: () =>
            showMenu(
              [
                ...RPES.map((r) => ({ label: `RPE ${r}${r === 10 ? ' · nothing left' : r >= 9 ? ' · 1 left' : r >= 8 ? ' · 2 left' : ''}`, onPress: () => patch(i, { rpe: r }) })),
                ...(s.rpe != null ? [{ label: 'Clear RPE', onPress: () => patch(i, { rpe: null }) }] : []),
              ],
              'How hard was it? (reps left in the tank)',
            ),
        },
        ...(e.sets.length > 1 ? [{ label: 'Delete this set', destructive: true, onPress: () => onSets(e.sets.filter((_, j) => j !== i)) }] : []),
      ],
      `Set ${numbers[i]}`,
    );
  }

  return (
    <Card style={{ gap: Spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens your history for this exercise"
          onPress={() => router.push({ pathname: '/exercise', params: { name: e.name } })}
          style={{ flexShrink: 1 }}>
          <T variant="headline" color={c.accentText} numberOfLines={2}>
            {e.name}
          </T>
        </Pressable>
        <DemoButton name={e.name} />
        <View style={{ flex: 1 }} />
        {editable ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`More for ${e.name}`} hitSlop={10} onPress={onMenu}>
            <Icon name="more" size={22} color={c.text2} />
          </Pressable>
        ) : null}
      </View>

      {e.target ? (
        <T variant="footnote" color={c.training}>
          Coach: {e.target}
        </T>
      ) : null}
      {last ? (
        <T variant="footnote">
          Last time · {formatDay(last.date)}: {summarise(last.sets, last.kind)}
        </T>
      ) : (
        <T variant="footnote">First time logging this one.</T>
      )}

      {e.notes != null ? (
        editable ? (
          <TextInput
            value={e.notes}
            onChangeText={(t) => onNotes(t.slice(0, 500))}
            placeholder="Note: seat height, grip, how it felt…"
            placeholderTextColor={c.text3}
            selectionColor={c.accentLine}
            multiline
            accessibilityLabel={`Note for ${e.name}`}
            style={{ backgroundColor: c.raised, color: c.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, minHeight: 38 }}
          />
        ) : e.notes ? (
          <T variant="footnote" color={c.text}>
            Note: {e.notes}
          </T>
        ) : null
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingTop: 4 }}>
        <T variant="caption" color={c.text3} style={{ width: 34, textAlign: 'center' }}>
          SET
        </T>
        <T variant="caption" color={c.text3} style={{ flex: 1 }}>
          PREVIOUS
        </T>
        {cols.map((col) => (
          <T key={col.field} variant="caption" color={c.text3} style={{ width: 66, textAlign: 'center' }}>
            {col.label}
          </T>
        ))}
        <View style={{ width: 38 }} />
      </View>

      {e.sets.map((s, i) => {
        const p = prev[Number(numbers[i]) - 1];
        const target = (field: Field) => show(p?.[field], field) || '–';
        return (
          <View key={i} style={{ gap: 2 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Spacing.sm,
                borderRadius: 10,
                paddingVertical: 2,
                backgroundColor: s.done ? c.goodBg : 'transparent',
              }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Set ${numbers[i]} options`}
                disabled={!editable}
                onPress={() => setMenu(i)}
                style={{ width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: editable ? c.raised : 'transparent' }}>
                <T style={{ fontWeight: '700' }} color={s.warmup ? c.warn : c.text}>
                  {numbers[i]}
                </T>
              </Pressable>
              <T variant="footnote" style={{ flex: 1 }} numberOfLines={1}>
                {s.warmup ? 'Warm-up' : short(p, e.kind)}
              </T>
              {cols.map((col) => (
                <Cell
                  key={col.field}
                  value={s[col.field]}
                  field={col.field}
                  placeholder={target(col.field)}
                  editable={editable}
                  done={s.done}
                  label={`Set ${numbers[i]} ${col.label.toLowerCase()}`}
                  onChange={(v) => patch(i, { [col.field]: v })}
                />
              ))}
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: s.done }}
                accessibilityLabel={`Set ${numbers[i]} done`}
                disabled={!editable}
                onPress={() => tick(i)}
                hitSlop={4}
                style={{
                  width: 38,
                  height: 34,
                  borderRadius: 10,
                  backgroundColor: s.done ? c.good : c.raised,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Icon name="check" size={18} color={s.done ? c.onAccent : c.text3} strokeWidth={3} />
              </Pressable>
            </View>
            {marks[i].length || s.rpe != null ? (
              <View style={{ flexDirection: 'row', gap: 6, paddingLeft: 42 }}>
                {marks[i].map((m) => (
                  <View key={m} style={{ paddingHorizontal: 8, height: 20, borderRadius: 10, backgroundColor: c.warnBg, justifyContent: 'center' }}>
                    <T variant="caption" color={c.warn} style={{ fontWeight: '700' }}>
                      PR · {m}
                    </T>
                  </View>
                ))}
                {s.rpe != null ? (
                  <T variant="caption" color={c.text2}>
                    RPE {s.rpe}
                  </T>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      {editable && e.sets.length < MAX_SETS ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onSets([...e.sets, nextSet(e.sets)])}
          style={({ pressed }) => ({ height: 38, borderRadius: 10, backgroundColor: pressed ? c.pressed : c.raised, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 })}>
          <Icon name="plus" size={16} color={c.text} />
          <T style={{ fontWeight: '600' }}>Add set</T>
        </Pressable>
      ) : null}
    </Card>
  );
}

function mergeBest(best: ReturnType<typeof records>, s: WorkoutSet) {
  const r = records([{ sets: [s] }]);
  const m = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
  return {
    heaviest: m(best.heaviest, r.heaviest),
    bestE1rm: m(best.bestE1rm, r.bestE1rm),
    mostReps: m(best.mostReps, r.mostReps),
    longest: m(best.longest, r.longest),
    farthest: m(best.farthest, r.farthest),
  };
}
