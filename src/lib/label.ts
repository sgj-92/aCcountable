/**
 * Reading a nutrition label from photos: the AI transcribes the panel (per 100 g/ml and a
 * serving), you check it, and it's logged and kept in your Pantry (under its barcode if scanned).
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { prepareImageAt } from './scan';
import { supabase } from './supabase';

export interface LabelReading {
  is_label: boolean;
  name: string;
  brand: string;
  per: 'g' | 'ml';
  kcal_100: number;
  protein_100: number;
  carbs_100: number;
  fat_100: number;
  serving_label: string;
  serving_size: number;
  pack_size: number;
  /** Some per-100 values were worked out (from per-serving values or kJ). */
  derived: boolean;
  notes: string;
}

/** Most photos of one pack: the panel, and the front for its name. */
export const MAX_LABEL_PHOTOS = 3;

/** Small print needs more pixels than a plate of food. */
export const prepareLabelPhoto = (uri: string) => prepareImageAt(uri, 1800, 0.8);

export async function readLabel(photos: string[]): Promise<LabelReading> {
  const { data, error } = await supabase.functions.invoke<LabelReading>('analyze-food', {
    body: { mode: 'label', images: photos.map((d) => ({ data: d, mediaType: 'image/jpeg' })) },
  });
  if (error) {
    let message: string | undefined;
    if (error instanceof FunctionsHttpError) {
      try {
        const body = await error.context.json();
        if (typeof body?.error === 'string') message = body.error;
      } catch {
        // not JSON
      }
    }
    throw new Error(message ?? (error.message || 'Couldn’t read the label'));
  }
  if (!data) throw new Error('Couldn’t read the label');
  return data;
}

export interface Per100 {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** A per-100 reading scaled to an amount, rounded as a diary entry is. */
export function amountOf(per: Per100, grams: number) {
  const f = grams / 100;
  const r1 = (n: number) => Math.round(n * f * 10) / 10;
  return { kcal: Math.round(per.kcal * f), protein_g: r1(per.protein), carbs_g: r1(per.carbs), fat_g: r1(per.fat) };
}

/**
 * Whether the calories disagree with the macros by more than a label normally does (fibre,
 * alcohol and polyols explain a little): a sign a digit was misread.
 */
export function labelMismatch(per: Per100): boolean {
  const fromMacros = per.protein * 4 + per.carbs * 4 + per.fat * 9;
  if (per.kcal < 20 && fromMacros < 20) return false;
  return Math.abs(fromMacros - per.kcal) > Math.max(25, per.kcal * 0.2);
}

/** Quick amounts to pick from: one serving, 100 g, the whole pack (those the label gives). */
export function amountChoices(r: Pick<LabelReading, 'serving_label' | 'serving_size' | 'pack_size' | 'per'>): { label: string; grams: number }[] {
  const unit = r.per;
  const out: { label: string; grams: number }[] = [];
  if (r.serving_size > 0) {
    const printed = r.serving_label.trim();
    const plain = !printed || /^\d+(\.\d+)?\s*(g|ml)$/i.test(printed);
    out.push({ label: plain ? `1 serving · ${fmtAmount(r.serving_size)} ${unit}` : `${printed} · ${fmtAmount(r.serving_size)} ${unit}`, grams: r.serving_size });
  }
  if (!out.some((o) => o.grams === 100)) out.push({ label: `100 ${unit}`, grams: 100 });
  if (r.pack_size > 0 && !out.some((o) => o.grams === r.pack_size)) out.push({ label: `Whole pack · ${fmtAmount(r.pack_size)} ${unit}`, grams: r.pack_size });
  return out;
}

const fmtAmount = (n: number) => String(Math.round(n * 10) / 10);

/** A countable serving ("1 bar", "2 biscuits") as a unit for the Pantry: { name: "bar", grams }. */
export function servingUnit(label: string, grams: number): { name: string; grams: number } | null {
  if (!(grams > 0)) return null;
  const m = label.trim().match(/^(1|one|a|an)\s+([a-z][a-z -]{1,24}?)\s*(\(|$)/i);
  if (!m) return null;
  const name = m[2].trim().toLowerCase();
  if (/^(serving|portion|g|ml|gram|grams)$/.test(name)) return null;
  return { name, grams };
}
