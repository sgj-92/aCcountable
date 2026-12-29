import { Text, View } from 'react-native';

import { BrandMark } from '@/components/brand-mark';
import { Icon } from '@/components/icon';
import { fmt, Num } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { litresText, writtenLines, type ShareDaySummary } from '@/lib/share-day';

/** Width of the picture (points); captured at the screen's pixel ratio. */
export const SHARE_CARD_WIDTH = 360;

/** A bar of eaten against target: red past 105%. */
function Bar({ value, target, color }: { value: number; target: number; color: string }) {
  const c = useTheme();
  const pct = target > 0 ? value / target : 0;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.raised, overflow: 'hidden' }}>
      <View
        style={{
          width: `${Math.min(100, Math.round(pct * 100))}%`,
          height: '100%',
          borderRadius: 3,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

/**
 * The day as one picture: what kind of day, calories and macros against targets, training, and
 * each meal's foods. Fixed width, so it looks the same on every phone.
 */
export function ShareDayCard({
  summary,
  dateLabel,
  title,
  note,
  written,
  water,
  steps,
}: {
  /** The day as written ("As you wrote it"): shown instead of the numbers when nothing's counted. */
  written?: string | null;
  water?: { ml: number; target: number } | null;
  steps?: number | null;
  summary: ShareDaySummary;
  /** e.g. "Wednesday 9 December" */
  dateLabel: string;
  /** e.g. "Strength + Padel day" */
  title: string;
  /** e.g. "Diary only: not counted" */
  note?: string | null;
}) {
  const c = useTheme();
  const { eaten, target } = summary;
  const left = target.kcal - eaten.kcal;
  const macros = [
    { key: 'P', label: 'Protein', value: eaten.protein, target: target.protein, color: c.protein },
    { key: 'F', label: 'Fat', value: eaten.fat, target: target.fat, color: c.fat },
    { key: 'C', label: 'Carbs', value: eaten.carbs, target: target.carbs, color: c.carbs },
  ];
  const small = { color: c.text2, fontSize: 13 } as const;
  const counted = summary.foodCount > 0;
  const lines = writtenLines(written);
  const stats = [
    water && water.ml > 0
      ? { key: 'water', icon: 'drop' as const, color: c.info, label: 'WATER', value: litresText(water.ml), sub: `of ${litresText(water.target)}`, share: water.ml / water.target }
      : null,
    steps != null ? { key: 'steps', icon: 'steps' as const, color: c.good, label: 'STEPS', value: fmt(steps), sub: 'steps', share: null } : null,
  ].filter((x) => x != null);
  const section = { color: c.text3, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 } as const;

  return (
    <View
      style={{
        width: SHARE_CARD_WIDTH,
        backgroundColor: c.surface,
        borderRadius: 28,
        padding: 22,
        gap: 18,
      }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <BrandMark size={34} />
        <View style={{ flex: 1 }}>
          <Text style={small} numberOfLines={1}>
            {dateLabel}
          </Text>
          <Text style={{ color: c.text, fontSize: 21, fontWeight: '800' }} numberOfLines={2}>
            {title}
          </Text>
        </View>
      </View>

      {/* Calories and macros: only for a day with food counted (no row of zeros). */}
      {counted ? (
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Icon name="flame" size={22} color={c.accentText} strokeWidth={2.2} />
            <Num size="l">{fmt(eaten.kcal)}</Num>
            <Text style={[small, { paddingBottom: 4 }]}>/ {fmt(target.kcal)} kcal</Text>
          </View>
          <Text
            style={{
              color: c.text2,
              fontSize: 14,
              fontWeight: '700',
              paddingBottom: 4,
            }}>
            {left >= 0 ? `${fmt(left)} left` : `${fmt(-left)} over`}
          </Text>
        </View>
        <Bar value={eaten.kcal} target={target.kcal} color={c.accent} />
        {note ? <Text style={small}>{note}</Text> : null}
      </View>
      ) : null}

      {counted ? (
      <View style={{ flexDirection: 'row', gap: 14 }}>
        {macros.map((m) => (
          <View key={m.key} style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: m.color, fontSize: 12, fontWeight: '800' }}>{m.label.toUpperCase()}</Text>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
              {fmt(m.value)}
              <Text style={{ color: c.text2, fontWeight: '500' }}> / {fmt(m.target)} g</Text>
            </Text>
            <Bar value={m.value} target={m.target} color={m.color} />
          </View>
        ))}
      </View>
      ) : null}

      {/* What I ate, as written: the heart of the picture on a day without calories. */}
      {!counted && lines.length ? (
        <View style={{ gap: 10 }}>
          <Text style={section}>WHAT I ATE</Text>
          {lines.slice(0, 10).map((l, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: c.accentBg,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 1,
                }}>
                <Text style={{ color: c.accentText, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{i + 1}</Text>
              </View>
              <Text style={{ flex: 1, color: c.text, fontSize: 15, lineHeight: 21, fontWeight: '500' }} numberOfLines={3}>
                {l}
              </Text>
            </View>
          ))}
          {lines.length > 10 ? <Text style={small}>+{lines.length - 10} more</Text> : null}
        </View>
      ) : null}

      {/* Water and steps */}
      {stats.length ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {stats.map((t) => (
            <View key={t.key} style={{ flex: 1, backgroundColor: c.raised, borderRadius: 18, padding: 14, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={t.icon} size={15} color={t.color} strokeWidth={2.4} />
                <Text style={{ color: t.color, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>{t.label}</Text>
              </View>
              <Text style={{ color: c.text, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{t.value}</Text>
              {t.share != null ? (
                <View style={{ gap: 6 }}>
                  <Text style={small}>{t.sub}</Text>
                  <Bar value={t.share} target={1} color={t.color} />
                </View>
              ) : (
                <Text style={small}>{t.sub}</Text>
              )}
            </View>
          ))}
        </View>
      ) : null}

      {/* Training */}
      <View style={{ gap: 8 }}>
        <Text style={section}>TRAINING</Text>
        {summary.training.length ? (
          summary.training.map((t, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: c.trainingBg,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Icon name="stopwatch" size={16} color={c.training} strokeWidth={2.2} />
              </View>
              <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
                {t.label}
                <Text style={{ color: c.text2, fontWeight: '400' }}> · {fmt(t.minutes)} min</Text>
              </Text>
              {t.kcal != null && t.kcal > 0 ? (
                <Text style={{ color: c.training, fontSize: 14, fontWeight: '700' }}>+{fmt(t.kcal)} kcal</Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={{ color: c.text2, fontSize: 15 }}>Rest day</Text>
        )}
      </View>

      {/* Food */}
      {counted || !lines.length ? (
      <View style={{ gap: 10 }}>
        <Text style={section}>
          FOOD{summary.foodCount ? ` · ${summary.foodCount} ITEM${summary.foodCount === 1 ? '' : 'S'}` : ''}
        </Text>
        {summary.meals.length ? (
          summary.meals.map((m, i) => (
            <View key={i} style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                  {m.title}
                </Text>
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                  {fmt(m.kcal)} kcal
                </Text>
              </View>
              <Text style={{ color: c.text2, fontSize: 13, lineHeight: 18 }} numberOfLines={3}>
                {m.foods.join(', ')}
              </Text>
            </View>
          ))
        ) : (
          <Text style={{ color: c.text2, fontSize: 15 }}>Nothing logged</Text>
        )}
      </View>
      ) : null}

      <Text style={{ color: c.text3, fontSize: 11, textAlign: 'center' }}>Tracked with aCcountable</Text>
    </View>
  );
}
