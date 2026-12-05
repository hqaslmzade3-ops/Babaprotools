import type { LucideProps } from 'lucide-react';
import {
  Image, Music, Film, FileText, Table, Presentation, Box, Archive, Type,
  Captions, Braces, MapPin, File,
} from 'lucide-react';

const MAP: Record<string, React.ComponentType<LucideProps>> = {
  Image,
  Music,
  Film,
  FileText,
  Table,
  Presentation,
  Box,
  Archive,
  Type,
  Captions,
  Braces,
  MapPin,
  File,
};

export function Icon({ name, ...props }: { name: string } & LucideProps) {
  const Cmp = MAP[name] ?? File;
  return <Cmp {...props} />;
}
