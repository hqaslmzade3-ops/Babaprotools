import type { FormatCategory } from './formats';
import { isSupported } from './conversions';

export interface PopularPair {
  from: string;
  to: string;
  category: FormatCategory;
  supported: boolean;
}

// `supported` is derived from the real conversion rules, so it can never go out of date.
const pair = (from: string, to: string, category: FormatCategory): PopularPair => ({
  from,
  to,
  category,
  supported: isSupported(from, to),
});

export const POPULAR_PAIRS: PopularPair[] = [
  pair('png', 'jpg', 'image'),
  pair('jpg', 'png', 'image'),
  pair('webp', 'png', 'image'),
  pair('svg', 'png', 'image'),
  pair('mp4', 'mp3', 'audio'),
  pair('mp3', 'wav', 'audio'),
  pair('mp3', 'mp4', 'video'),
  pair('mp4', 'webm', 'video'),
  pair('docx', 'pdf', 'document'),
  pair('png', 'pdf', 'document'),
  pair('gif', 'mp4', 'video'),
  pair('glb', 'gltf', 'model3d'),
];

export const CATEGORY_ORDER: FormatCategory[] = [
  'image',
  'audio',
  'video',
  'document',
  'spreadsheet',
  'presentation',
  'model3d',
  'archive',
  'font',
  'subtitle',
  'data',
  'gis',
];
