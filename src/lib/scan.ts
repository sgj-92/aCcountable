import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';

export interface ScannedItem {
  name: string;
  portion: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  confidence: 'low' | 'medium' | 'high';
}

export interface ScanResult {
  is_food: boolean;
  meal_name: string;
  items: ScannedItem[];
  notes: string;
  model: string;
}

/**
 * Downscale + JPEG-compress a photo before upload. ~1280px is plenty for food
 * recognition and keeps the request small (and the vision tokens cheap).
 */
export function prepareImage(uri: string): Promise<string> {
  return prepareImageAt(uri, 1280, 0.7);
}

/** The same at another size and quality (labels need more pixels for small print). */
export async function prepareImageAt(uri: string, size: number, compress: number): Promise<string> {
  const ref = await ImageManipulator.manipulate(uri, { maxWidth: size, maxHeight: size }).renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  if (!out.base64) throw new Error('Could not read the photo');
  return out.base64;
}

/** One round of feedback: the estimate the person replied to, and their reply. */
export interface ScanTurn {
  previous: ScanResult;
  reply: string;
}

/** Most photos of one meal sent together. */
export const MAX_SCAN_PHOTOS = 6;

/**
 * Estimates a meal from already-prepared photos (one, or several of the same meal). With `turns`,
 * the AI sees its earlier estimates and the person's replies, and returns an updated one.
 */
export async function analyzeFood(photos: string | string[], note?: string, turns: ScanTurn[] = []): Promise<ScanResult> {
  const list = typeof photos === 'string' ? [photos] : photos;
  const { data, error } = await supabase.functions.invoke<ScanResult>('analyze-food', {
    body: {
      // One photo goes the way it always has; several as a list.
      ...(list.length === 1
        ? { imageBase64: list[0], mediaType: 'image/jpeg' }
        : { images: list.map((d) => ({ data: d, mediaType: 'image/jpeg' })) }),
      note: note?.trim() || undefined,
      turns: turns.length ? turns : undefined,
    },
  });
  if (error) {
    // Surface the function's own error message when it sent one.
    let message: string | undefined;
    if (error instanceof FunctionsHttpError) {
      try {
        const body = await error.context.json();
        if (typeof body?.error === 'string') message = body.error;
      } catch {
        // Non-JSON error body; fall through to the generic message.
      }
    }
    throw new Error(message ?? (error.message || 'Photo analysis failed'));
  }
  if (!data) throw new Error('Photo analysis returned nothing');
  return data;
}

export async function analyzeFoodPhoto(uri: string, note?: string): Promise<ScanResult> {
  return analyzeFood(await prepareImage(uri), note);
}
