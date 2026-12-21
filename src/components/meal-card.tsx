import { router } from 'expo-router';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Line } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { fmt, Num, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ReorderList } from '@/components/reorder-list';
import { addFoodEntry, deleteFood, updateFood, updateFoods, type FoodEntry } from '@/lib/api';
import { today } from '@/lib/dates';
import { formatClock } from '@/lib/fasting';
import { foodUnits, unitKey, unitName } from '@/lib/food-groups';
import type { MealTime } from '@/lib/meal-times';
import { eatenMinutes, type MealSlot } from '@/lib/meals';
import { amountLabel, deletePlanItems, type PlanItem } from '@/lib/plans';
import { shortFoodName } from '@/lib/share-day';

/** Something picked on Today: a food you logged, or a planned food (with the plan's amount). */
export type Picked = { kind: 'food'; entry: FoodEntry } | { kind: 'plan'; item: PlanItem; grams: number };
export const pickedId = (p: Picked) => (p.kind === 'food' ? p.entry.id : p.item.id);

/** Picking several foods on Today, to log, retime, move or delete them together. */
export interface FoodSelection {
  active: boolean;
  picked: ReadonlyMap<string, Picked>;
  toggle: (p: Picked) => void;
  /** Starts selecting, with these picked (or none). */
  start: (p?: Picked | Picked[]) => void;
  /** Picks or unpicks several at once (a group's foods). */
  setMany: (ps: Picked[], on: boolean) => void;
  stop: () => void;
}

/** Swipe left to show a red button (Delete, or Remove for a planned food); tap it to do it. */
function SwipeToDelete({
  enabled,
  label,
  name,
  onDelete,
  children,
}: {
  enabled: boolean;
  label: string;
  name: string;
  onDelete: () => void;
  children: ReactNode;
}) {
  const c = useTheme();
  return (
    <ReanimatedSwipeable
      enabled={enabled}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(progress, _t, methods) => (
        <SwipeAction progress={progress}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label} ${name}`}
            onPress={() => {
              methods.close();
              onDelete();
            }}
            style={{ flex: 1, backgroundColor: c.alert, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: c.onAlert, fontSize: 15, fontWeight: '700' }}>{label}</Text>
          </Pressable>
        </SwipeAction>
      )}>
      {children}
    </ReanimatedSwipeable>
  );
}

/** The red button, invisible until you start swiping (so no red shows at a card's rounded corners). */
function SwipeAction({ progress, children }: { progress: SharedValue<number>; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: progress.get() > 0.01 ? 1 : 0 }));
  return <Animated.View style={[{ width: 88 }, style]}>{children}</Animated.View>;
}

/** The round tick shown on each food while selecting. */
function SelectTick({ checked }: { checked: boolean }) {
  const c = useTheme();
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: checked ? c.accent : c.text3,
        backgroundColor: checked ? c.accent : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      {checked ? <Icon name="check" size={14} color={c.onAccent} strokeWidth={3} /> : null}
    </View>
  );
}
export const FoodSelectionContext = createContext<FoodSelection | null>(null);

/** Timeline layout: how far the food cards sit in from the dashed line's side. */
const RAIL = 72;

/** The timeline's dashed line, drawn behind its meals (time pills sit over it). */
export function MealTimeline({ children }: { children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ gap: Spacing.xl }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 35, top: 18, bottom: 8, width: 2 }}>
        <Svg width={2} height="100%">
          <Line x1={1} y1={0} x2={1} y2="100%" stroke={c.line} strokeWidth={2} strokeDasharray="5 7" />
        </Svg>
      </View>
      {children}
    </View>
  );
}


/** One meal section on Today: name, total, a round + and its food rows. */
export function MealCard({
  label,
  meal,
  date,
  items,
  slots,
  diary,
  planned = [],
  onLogPlanned,
  time,
  onChanged,
  variant = 'card',
  timeGroup,
  readOnly,
  onComment,
  collapsed,
  onExpand,
}: {
  /** Collapsed day view: just the header and a line naming its foods; tap it to open (onExpand). */
  collapsed?: boolean;
  onExpand?: () => void;
  /** Looking, not editing (a coach viewing a client's diary): no add, edit, move or log. */
  readOnly?: boolean;
  /** Read-only: tapping the meal or one of its foods starts a message about it. */
  onComment?: (label: string) => void;
  /** By-time meals: this group's time (no meal name shown); its entries are moved/timed together. */
  timeGroup?: { minutes: number | null };
  /** "timeline": a time pill on the dashed line, the meal's totals beside it, and each food as its own card. */
  variant?: 'card' | 'timeline';
  /** Suggested time for this meal (when training has a start time). */
  time?: MealTime;
  /** Planned foods for this meal not eaten yet, with the amount the plan has for them. */
  planned?: { item: PlanItem; grams: number }[];
  onLogPlanned?: (item: PlanItem, grams: number) => void;
  /** Diary-only day: food can be logged without calories. */
  diary?: boolean;
  label: string;
  meal: string;
  date: string;
  items: FoodEntry[];
  /** All meal headings, for "Move to meal". */
  slots: MealSlot[];
  onChanged: () => void;
}) {
  const c = useTheme();
  const selection = useContext(FoodSelectionContext);
  // While selecting, each food gets a grip to drag it into place; the new order shows at once and is saved.
  // (Only until the foods reload with their saved positions.)
  const loaded = items.map((f) => `${f.id}:${f.position ?? ''}`).join(',');
  const [dropped, setDropped] = useState<{ keys: string[]; loaded: string } | null>(null);
  const order = dropped?.loaded === loaded ? dropped.keys : null;
  const units = (() => {
    const us = foodUnits(items);
    if (!order) return us;
    const at = (u: (typeof us)[number]) => {
      const i = order.indexOf(unitKey(u));
      return i < 0 ? Infinity : i;
    };
    return us.map((u, i) => ({ u, i, p: at(u) })).sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.u);
  })();
  const reorder = async (keys: string[]) => {
    setDropped({ keys, loaded });
    try {
      await Promise.all(
        keys.map((k, position) => {
          const u = units.find((x) => unitKey(x) === k);
          const ids = !u ? [] : u.kind === 'food' ? [u.entry.id] : u.entries.map((e) => e.id);
          return updateFoods(ids, { position });
        }),
      );
      onChanged();
    } catch (e) {
      setDropped(null);
      Alert.alert('Couldn’t save the order', e instanceof Error ? e.message : String(e));
    }
  };
  const total = items.reduce((s, f) => s + f.kcal, 0);
  const plannedKcal = planned.reduce((t, p) => t + (p.item.kcal_100g * p.grams) / 100, 0);
  // A time you set for this meal (the earliest, if its foods differ).
  const setTimes = items.map((f) => f.eaten_at).filter((m): m is number => m != null);
  const setMinutes = setTimes.length ? Math.min(...setTimes) : null;
  const scanInstead = () =>
    router.push({
      pathname: '/scan',
      params: {
        date,
        meal,
        replace: planned.map((p) => p.item.id).join(','),
        planned: planned.map((p) => `${p.item.name} ${amountLabel(p.item, p.grams)}`).join(', '),
        plannedKcal: String(Math.round(plannedKcal)),
        ...timeParam,
      },
    });
  const timeParam = timeGroup?.minutes != null ? { time: String(timeGroup.minutes) } : {};
  const addFood = () =>
    router.push({ pathname: '/food', params: { date, meal, ...timeParam, ...(diary ? { diary: '1' } : {}) } });
  // Set the meal's time or move it (a time group: just its entries).
  const editTime = () =>
    router.push({
      pathname: '/meal-time',
      params: timeGroup ? { date, ids: items.map((f) => f.id).join(',') } : { date, meal },
    });
  // Collapsed: one line naming what was eaten (and what's still planned).
  const summary = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${[...items.map((f) => f.name), ...planned.map((p) => `${p.item.name} (planned)`)].join(', ')}. Show the foods`}
      onPress={onExpand}
      disabled={!onExpand}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, paddingTop: 2, paddingBottom: variant === 'card' ? 12 : 2 })}>
      <T variant="footnote" numberOfLines={2}>
        {items.length
          ? foodUnits(items)
              .map((u) => shortFoodName(unitName(u)))
              .join(', ')
          : null}
        {planned.length ? (
          <Text style={{ color: c.text3 }}>
            {items.length ? ' · planned: ' : 'Planned: '}
            {planned.map((p) => shortFoodName(p.item.name)).join(', ')}
          </Text>
        ) : null}
      </T>
    </Pressable>
  );
  const rows = collapsed ? (
    items.length || planned.length ? summary : null
  ) : (
    <>
      <ReorderList
        keys={units.map(unitKey)}
        gap={variant === 'timeline' ? Spacing.sm : 0}
        enabled={!readOnly && !!selection?.active}
        onReorder={reorder}
        renderItem={(key, grip) => {
          const u = units.find((x) => unitKey(x) === key);
          if (!u) return null;
          return u.kind === 'food' ? (
          <FoodRow
            entry={u.entry}
            grip={grip}
            slots={slots}
            onChanged={onChanged}
            boxed={variant === 'timeline'}
            readOnly={readOnly}
            onComment={onComment ? () => onComment(`${label} · ${u.entry.name} (${fmt(u.entry.kcal)} kcal)`) : undefined}
          />
        ) : (
          <GroupRow
            id={u.id}
            grip={grip}
            name={u.name}
            entries={u.entries}
            date={date}
            slots={slots}
            onChanged={onChanged}
            boxed={variant === 'timeline'}
            readOnly={readOnly}
            onComment={onComment ? () => onComment(`${label} · ${u.name} (${fmt(u.entries.reduce((t, e) => t + e.kcal, 0))} kcal)`) : undefined}
          />
          );
        }}
      />
      {planned.map(({ item, grams }) => (
        <PlannedRow
          key={item.id}
          item={item}
          grams={grams}
          onLog={onLogPlanned && !readOnly ? () => onLogPlanned(item, grams) : undefined}
          onChanged={onChanged}
          boxed={variant === 'timeline'}
          readOnly={readOnly}
        />
      ))}
    </>
  );

  if (variant === 'timeline') {
    // The pill: a time group's time; else a time you set, the suggested time (around training),
    // or when the meal was first logged.
    const logged = items.map(eatenMinutes).filter((m): m is number => m != null);
    const minutes = timeGroup
      ? timeGroup.minutes
      : setMinutes != null
        ? setMinutes
        : (time?.minutes ?? (logged.length ? Math.min(...logged) : null));
    const sum = (k: 'protein_g' | 'fat_g' | 'carbs_g') => items.reduce((t, f) => t + (f[k] || 0), 0);
    return (
      <View style={{ gap: Spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 36 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${minutes != null ? `${timeGroup ? 'Eaten' : label} at ${formatClock(minutes)}` : label}. Set the time${timeGroup ? '' : ' or move this meal'}`}
            onPress={readOnly ? () => onComment?.(`${label}${items.length ? ` · ${fmt(total)} kcal` : ''}`) : editTime}
            disabled={readOnly ? !onComment : items.length === 0 && planned.length === 0}
            style={({ pressed }) => ({
              opacity: pressed ? 0.6 : 1,
              minWidth: RAIL,
              height: 34,
              paddingHorizontal: 12,
              borderRadius: 17,
              backgroundColor: time?.tag ? c.trainingBg : c.raised,
              alignItems: 'center',
              justifyContent: 'center',
            })}>
            <Text style={{ color: time?.tag ? c.training : c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
              {minutes != null ? formatClock(minutes) : timeGroup ? 'Planned' : label}
            </Text>
          </Pressable>
          {readOnly ? null : (
            <SmallRound icon="plus" label={`Add food to ${timeGroup ? `the ${minutes != null ? formatClock(minutes) : 'planned'} meal` : label}`} onPress={addFood} />
          )}
          {!readOnly && planned.length && onLogPlanned && !items.length ? (
            <SmallRound icon="camera" label={`Scan what you're eating for ${label || 'this meal'} instead of the plan`} onPress={scanInstead} />
          ) : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            {minutes != null && !timeGroup ? (
              <T variant="footnote" numberOfLines={1}>
                {label}
                {time?.tag === 'pre' ? ' · pre' : time?.tag === 'post' ? ' · post' : ''}
              </T>
            ) : null}
          </View>
          {items.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Num size="xxs" style={{ fontSize: 15 }}>
                {fmt(total)}
                <Text style={{ fontSize: 12, fontWeight: '600', color: c.text2 }}> kcal</Text>
              </Num>
              <MacroBadge value={sum('protein_g')} letter="P" color={c.protein} />
              <MacroBadge value={sum('fat_g')} letter="F" color={c.fat} />
              <MacroBadge value={sum('carbs_g')} letter="C" color={c.carbs} />
            </View>
          ) : (
            <T variant="footnote" color={c.text3}>
              {planned.length ? `${planned.length} planned · ≈ ${fmt(plannedKcal)} kcal` : 'Nothing yet'}
            </T>
          )}
        </View>
        <View style={{ marginLeft: RAIL, gap: Spacing.sm }}>
          {rows}
        </View>
      </View>
    );
  }

  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: 20,
        paddingLeft: Spacing.lg,
        paddingRight: Spacing.sm,
        paddingVertical: 4,
        overflow: 'hidden',
        boxShadow: c.e1 === 'none' ? undefined : c.e1,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Set the time or move this meal"
          onPress={editTime}
          disabled={readOnly || (items.length === 0 && planned.length === 0)}
          style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}>
          <T variant="headline" numberOfLines={1}>
            {label}
          </T>
          {setMinutes != null ? (
            <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
              {formatClock(setMinutes)}
            </T>
          ) : time ? (
            <T variant="footnote" color={time.tag ? c.training : c.text2} style={{ fontVariant: ['tabular-nums'] }}>
              {formatClock(time.minutes)}
              {time.tag === 'pre' ? ' · before training' : time.tag === 'post' ? ' · after training' : ''}
            </T>
          ) : null}
          {items.length === 0 ? (
            <T variant="footnote" color={c.text3}>
              {planned.length ? `${planned.length} planned · ≈ ${fmt(plannedKcal)} kcal` : 'Nothing logged'}
            </T>
          ) : null}
        </Pressable>
        {items.length > 0 ? (
          <Num size="xs" color={c.text2}>
            {fmt(total)} kcal
          </Num>
        ) : null}
        {planned.length && onLogPlanned && !readOnly ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Scan what you're eating for ${label} instead of the plan`}
            onPress={scanInstead}
            style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="camera" size={17} color={c.accentText} strokeWidth={2.2} />
            </View>
          </PressableScale>
        ) : null}
        {readOnly ? null : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Add food to ${label}`}
            onPress={addFood}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" size={18} color={c.accentText} strokeWidth={2.4} />
            </View>
          </PressableScale>
        )}
      </View>
      {rows}
    </View>
  );
}

/** A small round button beside a meal's time (add food, scan instead of the plan). */
function SmallRound({ icon, label, onPress }: { icon: 'plus' | 'camera'; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={icon === 'plus' ? 16 : 15} color={c.accentText} strokeWidth={2.4} />
    </PressableScale>
  );
}

/** "19 (P)": a meal's grams of one macro, with its letter in a small circle. */
function MacroBadge({ value, letter, color }: { value: number; letter: string; color: string }) {
  const c = useTheme();
  return (
    <View
      accessibilityLabel={`${fmt(value)} grams ${letter === 'P' ? 'protein' : letter === 'F' ? 'fat' : 'carbs'}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{fmt(value)}</Text>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color, fontSize: 11, fontWeight: '800' }}>{letter}</Text>
      </View>
    </View>
  );
}

function FoodRow({
  entry,
  grip,
  slots,
  onChanged,
  boxed,
  readOnly,
  onComment,
}: {
  entry: FoodEntry;
  /** While reordering: the handle to drag it by. */
  grip?: ReactNode;
  slots: MealSlot[];
  onChanged: () => void;
  /** Its own rounded card (timeline), rather than a row in the meal's card. */
  boxed?: boolean;
  readOnly?: boolean;
  /** Read-only: tapping it starts a message about it. */
  onComment?: () => void;
}) {
  const c = useTheme();
  const selection = useContext(FoodSelectionContext);
  const selecting = !readOnly && !!selection?.active;
  const checked = !!selection?.picked.has(entry.id);
  const pick = { kind: 'food' as const, entry };

  const run = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChanged();
    } catch (e) {
      Alert.alert(`Could not ${what}`, e instanceof Error ? e.message : String(e));
    }
  };
  const remove = () => run('delete', () => deleteFood(entry.id));
  const confirmDelete = () =>
    Alert.alert('Delete entry?', entry.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: remove },
    ]);
  const moveMenu = () =>
    showMenu(
      slots
        .filter((s) => s.key !== entry.meal)
        .map((s) => ({ label: s.label, onPress: () => run('move', () => updateFood(entry.id, { meal: s.key })) })),
      'Move to meal',
    );
  const logAgain = () =>
    run('log again', () => {
      const { id: _id, created_at: _created, ...rest } = entry;
      return addFoodEntry({ ...rest, date: today(), position: null });
    });
  const longPress = () =>
    showMenu(
      [
        { label: 'Edit', onPress: () => router.push({ pathname: '/food', params: { id: entry.id } }) },
        { label: 'Move to meal', onPress: moveMenu },
        { label: 'Log again today', onPress: logAgain },
        { label: 'Save to pantry…', onPress: () => router.push({ pathname: '/pantry-save', params: { ids: entry.id } }) },
        { label: 'Delete', onPress: confirmDelete, destructive: true },
      ],
      entry.name,
    );

  // Nothing counted (a food kept as written on a diary day, black coffee…): say so, not a row of zeros.
  const blank = !entry.kcal && !entry.protein_g && !entry.carbs_g && !entry.fat_g;
  const meta = blank
    ? (entry.serving ?? 'No calories')
    : `${entry.serving ? `${entry.serving} · ` : ''}P ${fmt(entry.protein_g)} · C ${fmt(entry.carbs_g)} · F ${fmt(entry.fat_g)}`;

  const row = (
    <SwipeToDelete enabled={!readOnly && !selecting} label="Delete" name={entry.name} onDelete={remove}>
      <Pressable
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked } : undefined}
        accessibilityLabel={`${entry.name}, ${fmt(entry.kcal)} kcal. ${meta}`}
        accessibilityHint={
          selecting
            ? undefined
            : readOnly
              ? onComment
                ? 'Message about this food'
                : undefined
              : selection
                ? 'Opens the entry. Long-press to select several.'
                : 'Opens the entry. Long-press for more.'
        }
        disabled={readOnly && !onComment}
        onPress={
          selecting
            ? () => selection!.toggle(pick)
            : readOnly
              ? onComment
              : () => router.push({ pathname: '/food', params: { id: entry.id } })
        }
        onLongPress={
          readOnly ? undefined : selecting ? () => selection!.toggle(pick) : selection ? () => selection.start(pick) : longPress
        }
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: 56,
          paddingVertical: 10,
          paddingRight: Spacing.sm,
          ...(boxed ? { paddingLeft: Spacing.lg, paddingRight: Spacing.lg, minHeight: 60 } : { borderTopWidth: 1, borderTopColor: c.line }),
          backgroundColor: pressed || checked ? c.raised : c.surface,
        })}>
        {selecting ? <SelectTick checked={checked} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {entry.source === 'photo' ? <Icon name="camera" size={14} color={c.text2} strokeWidth={2.2} /> : null}
            <T numberOfLines={1} style={{ flexShrink: 1 }}>
              {entry.name}
            </T>
          </View>
          <T variant="footnote" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {meta}
          </T>
        </View>
        {blank ? null : <Num size="xs">{fmt(entry.kcal)}</Num>}
        {grip}
      </Pressable>
    </SwipeToDelete>
  );
  return boxed ? (
    <View style={{ borderRadius: 16, overflow: 'hidden', boxShadow: c.e1 === 'none' ? undefined : c.e1 }}>{row}</View>
  ) : (
    row
  );
}

/**
 * Foods grouped as one ("Latte w/ oat milk"): its name and the totals, with an arrow that opens it
 * to show (and edit) what's in it. Selecting picks all its foods.
 */
function GroupRow({
  id,
  grip,
  name,
  entries,
  date,
  slots,
  onChanged,
  boxed,
  readOnly,
  onComment,
}: {
  id: string;
  grip?: ReactNode;
  name: string;
  entries: FoodEntry[];
  date: string;
  slots: MealSlot[];
  onChanged: () => void;
  boxed?: boolean;
  readOnly?: boolean;
  onComment?: () => void;
}) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const selection = useContext(FoodSelectionContext);
  const selecting = !readOnly && !!selection?.active;
  const picks: Picked[] = entries.map((entry) => ({ kind: 'food', entry }));
  const checked = !!selection && entries.every((e) => selection.picked.has(e.id));
  const kcal = entries.reduce((t, e) => t + e.kcal, 0);
  const sum = (k: 'protein_g' | 'carbs_g' | 'fat_g') => entries.reduce((t, e) => t + (e[k] || 0), 0);
  const meta = `${entries.length} item${entries.length === 1 ? '' : 's'} · P ${fmt(sum('protein_g'))} · C ${fmt(sum('carbs_g'))} · F ${fmt(sum('fat_g'))}`;
  const removeAll = () =>
    Alert.alert(`Delete ${name}?`, `${entries.length} food${entries.length === 1 ? '' : 's'}: ${entries.map((e) => e.name).join(', ')}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await Promise.all(entries.map((e) => deleteFood(e.id)));
            onChanged();
          } catch (e) {
            Alert.alert('Couldn’t delete it', e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  const edit = () => router.push({ pathname: '/group-foods', params: { date, group: id } });

  const row = (
    <SwipeToDelete enabled={!readOnly && !selecting} label="Delete" name={name} onDelete={removeAll}>
      <Pressable
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked } : { expanded: open }}
        accessibilityLabel={`${name}, ${fmt(kcal)} kcal. ${meta}`}
        accessibilityHint={selecting ? undefined : open ? 'Hides what’s in it' : 'Shows what’s in it'}
        onPress={selecting ? () => selection!.setMany(picks, !checked) : () => setOpen(!open)}
        onLongPress={readOnly ? undefined : selecting ? () => selection!.setMany(picks, !checked) : selection ? () => selection.start(picks) : edit}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          minHeight: 56,
          paddingVertical: 10,
          paddingRight: Spacing.sm,
          ...(boxed ? { paddingLeft: Spacing.lg, paddingRight: Spacing.lg, minHeight: 60 } : { borderTopWidth: 1, borderTopColor: c.line }),
          backgroundColor: pressed || checked ? c.raised : c.surface,
        })}>
        {selecting ? <SelectTick checked={checked} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>
              {name}
            </T>
            <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
              <Icon name="chevron-right" size={15} color={c.text2} strokeWidth={2.4} />
            </View>
          </View>
          <T variant="footnote" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {meta}
          </T>
        </View>
        <Num size="xs">{fmt(kcal)}</Num>
        {grip}
      </Pressable>
    </SwipeToDelete>
  );

  return (
    <View style={{ gap: boxed ? Spacing.xs : 0 }}>
      {boxed ? (
        <View style={{ borderRadius: 16, overflow: 'hidden', boxShadow: c.e1 === 'none' ? undefined : c.e1 }}>{row}</View>
      ) : (
        row
      )}
      {open && !selecting ? (
        // What's in it: each food as usual (tap to edit, swipe to delete), set in under the group.
        <View
          style={{
            marginLeft: boxed ? Spacing.lg : Spacing.md,
            paddingLeft: Spacing.sm,
            borderLeftWidth: 2,
            borderLeftColor: c.line,
            gap: boxed ? Spacing.xs : 0,
          }}>
          {entries.map((e) => (
            <FoodRow key={e.id} entry={e} slots={slots} onChanged={onChanged} boxed={boxed} readOnly={readOnly} onComment={onComment} />
          ))}
          {readOnly ? null : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.lg, rowGap: 10, paddingVertical: 8, paddingLeft: 4 }}>
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => router.push({ pathname: '/build-meal', params: { date, group: id, name } })}>
                <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                  + Add a food
                </T>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={edit} hitSlop={6}>
                <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                  Rename or ungroup
                </T>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Save ${name} to your pantry`}
                hitSlop={6}
                onPress={() => router.push({ pathname: '/pantry-save', params: { ids: entries.map((e) => e.id).join(','), group: name } })}>
                <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                  Save to pantry
                </T>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** A planned food not eaten yet: tick to log it at the planned amount, tap to change the amount first. */
export function PlannedRow({
  item,
  grams,
  onLog,
  onChanged,
  boxed,
  readOnly,
}: {
  item: PlanItem;
  grams: number;
  onLog?: () => void;
  onChanged: () => void;
  /** Its own card (timeline): dashed, as it isn't eaten yet. */
  boxed?: boolean;
  readOnly?: boolean;
}) {
  const c = useTheme();
  const selection = useContext(FoodSelectionContext);
  const selecting = !readOnly && !!selection?.active;
  const checked = !!selection?.picked.has(item.id);
  const pick = { kind: 'plan' as const, item, grams };
  const kcal = Math.round((item.kcal_100g * grams) / 100);
  const changeAmount = () => router.push({ pathname: '/plan-item', params: { id: item.id, planned: String(grams) } });
  // Ate something else instead: take it off today's plan so the rest isn't shrunk to make room for it.
  const remove = async () => {
    try {
      await deletePlanItems([item.id]);
      onChanged();
    } catch (e) {
      Alert.alert('Couldn’t remove it', e instanceof Error ? e.message : String(e));
    }
  };
  const longPress = () =>
    showMenu(
      [
        ...(onLog ? [{ label: `Log ${amountLabel(item, grams)}`, onPress: onLog }] : []),
        { label: 'Change amount', onPress: changeAmount },
        { label: 'Remove from plan (ate something else)', onPress: remove, destructive: true },
      ],
      item.name,
    );
  const row = (
    <Pressable
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityState={selecting ? { checked } : undefined}
      accessibilityLabel={`Planned: ${item.name}, ${amountLabel(item, grams)}, ${kcal} kcal${selecting ? '' : '. Change amount'}`}
      accessibilityHint={selecting ? undefined : selection ? 'Long-press to select several.' : 'Long-press for more, such as removing it from the plan.'}
      disabled={readOnly}
      onPress={selecting ? () => selection!.toggle(pick) : changeAmount}
      onLongPress={selecting ? () => selection!.toggle(pick) : selection ? () => selection.start(pick) : longPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        minHeight: 56,
        paddingVertical: 10,
        paddingRight: Spacing.xs,
        ...(boxed
          ? {
              paddingLeft: Spacing.lg,
              paddingRight: Spacing.md,
              minHeight: 60,
              borderRadius: 16,
              borderWidth: 1.5,
              borderStyle: 'dashed' as const,
              borderColor: checked ? c.accentLine : c.line,
            }
          : { borderTopWidth: 1, borderTopColor: c.line }),
        // Solid, so the swipe's red button stays hidden behind it until you swipe.
        backgroundColor: pressed || checked ? c.raised : c.surface,
      })}>
      {selecting ? <SelectTick checked={checked} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={1} color={c.text2}>
          {item.name}
        </T>
        <T variant="footnote" numberOfLines={1} color={c.text3} style={{ fontVariant: ['tabular-nums'] }}>
          Planned · {amountLabel(item, grams)}
        </T>
      </View>
      <Num size="xs" color={c.text2}>
        {fmt(kcal)}
      </Num>
      {onLog && !selecting ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Log ${item.name}, ${amountLabel(item, grams)}`}
          onPress={onLog}
          hitSlop={6}
          style={({ pressed }) => ({
            width: 32,
            height: 32,
            borderRadius: 16,
            borderWidth: 2,
            borderColor: c.accentLine,
            backgroundColor: pressed ? c.accentBg : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          })}>
          <Icon name="check" size={16} color={c.accentText} strokeWidth={2.6} />
        </Pressable>
      ) : null}
    </Pressable>
  );
  // Swipe left to take it off the plan (ate something else).
  const swipe = (
    <SwipeToDelete enabled={!readOnly && !selecting} label="Remove" name={item.name} onDelete={remove}>
      {row}
    </SwipeToDelete>
  );
  return boxed ? <View style={{ borderRadius: 16, overflow: 'hidden' }}>{swipe}</View> : swipe;
}
