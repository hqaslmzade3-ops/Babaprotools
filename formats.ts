export type FormatCategory =
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'model3d'
  | 'archive'
  | 'font'
  | 'subtitle'
  | 'data'
  | 'gis';

export interface FormatDef {
  ext: string;
  name: string;
  category: FormatCategory;
  /** browser-side conversion engine can produce this as output */
  canOutput?: boolean;
  /** browser-side conversion engine can read this as input */
  canInput?: boolean;
  descriptionKey: string;
}

export interface CategoryDef {
  id: FormatCategory;
  icon: string;
  color: string;
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'image', icon: 'Image', color: '#00A8FF' },
  { id: 'audio', icon: 'Music', color: '#2DD4A7' },
  { id: 'video', icon: 'Film', color: '#F5B94B' },
  { id: 'document', icon: 'FileText', color: '#7ECBFF' },
  { id: 'spreadsheet', icon: 'Table', color: '#63E6BE' },
  { id: 'presentation', icon: 'Presentation', color: '#FF9E7A' },
  { id: 'model3d', icon: 'Box', color: '#C084FC' },
  { id: 'archive', icon: 'Archive', color: '#F0556B' },
  { id: 'font', icon: 'Type', color: '#9BD1FF' },
  { id: 'subtitle', icon: 'Captions', color: '#FFD166' },
  { id: 'data', icon: 'Braces', color: '#4ADE80' },
  { id: 'gis', icon: 'MapPin', color: '#38BDF8' },
];

const F = (
  ext: string,
  name: string,
  category: FormatCategory,
  opts: Partial<Pick<FormatDef, 'canOutput' | 'canInput'>> = {},
): FormatDef => ({
  ext: ext.toLowerCase(),
  name,
  category,
  canInput: opts.canInput,
  canOutput: opts.canOutput,
  descriptionKey: ext.toLowerCase(),
});

export const FORMATS: FormatDef[] = [
  // IMAGE
  F('png', 'Portable Network Graphics', 'image', { canInput: true, canOutput: true }),
  F('jpg', 'JPEG Image', 'image', { canInput: true, canOutput: true }),
  F('jpeg', 'JPEG Image', 'image', { canInput: true, canOutput: true }),
  F('webp', 'WebP Image', 'image', { canInput: true, canOutput: true }),
  F('gif', 'Graphics Interchange Format', 'image', { canInput: true, canOutput: true }),
  F('bmp', 'Bitmap Image', 'image', { canInput: true, canOutput: true }),
  F('avif', 'AV1 Image File Format', 'image', { canInput: true }),
  F('svg', 'Scalable Vector Graphics', 'image', { canInput: true, canOutput: true }),
  F('ico', 'Icon File', 'image', { canInput: true, canOutput: true }),
  F('tiff', 'Tagged Image File Format', 'image', { canOutput: true }),
  F('tif', 'Tagged Image File Format', 'image', { canOutput: true }),
  F('icns', 'Apple Icon Image', 'image'),
  F('heic', 'High Efficiency Image File Format', 'image'),
  F('heif', 'High Efficiency Image File Format', 'image'),
  F('jxl', 'JPEG XL Image', 'image'),
  F('psd', 'Photoshop Document', 'image'),
  F('ai', 'Adobe Illustrator Artwork', 'image'),
  F('eps', 'Encapsulated PostScript', 'image'),
  F('raw', 'Raw Image Data', 'image'),
  F('cr2', 'Canon Raw Version 2', 'image'),
  F('cr3', 'Canon Raw Version 3', 'image'),
  F('nef', 'Nikon Electronic Format', 'image'),
  F('arw', 'Sony Alpha Raw', 'image'),
  F('dng', 'Digital Negative', 'image'),
  F('orf', 'Olympus Raw Format', 'image'),
  F('raf', 'Fujifilm Raw Format', 'image'),
  F('rw2', 'Panasonic Raw', 'image'),
  F('ppm', 'Portable Pixmap', 'image', { canOutput: true }),
  F('pnm', 'Portable Anymap', 'image'),
  F('jfif', 'JPEG File Interchange Format', 'image'),
  F('pgm', 'Portable Graymap', 'image'),
  F('pbm', 'Portable Bitmap', 'image'),
  F('hdr', 'High Dynamic Range Image', 'image'),
  F('exr', 'OpenEXR Image', 'image'),
  F('tga', 'Truevision TARGA', 'image', { canOutput: true }),
  F('dds', 'DirectDraw Surface', 'image'),
  F('ktx', 'Khronos Texture', 'image'),
  F('jp2', 'JPEG 2000', 'image'),
  F('j2k', 'JPEG 2000 Code Stream', 'image'),
  F('apng', 'Animated Portable Network Graphics', 'image'),
  // AUDIO
  F('mp3', 'MPEG Audio Layer III', 'audio', { canInput: true, canOutput: true }),
  F('wav', 'Waveform Audio File', 'audio', { canInput: true, canOutput: true }),
  F('ogg', 'Ogg Vorbis Audio', 'audio', { canInput: true, canOutput: true }),
  F('flac', 'Free Lossless Audio Codec', 'audio', { canInput: true, canOutput: true }),
  F('aac', 'Advanced Audio Coding', 'audio', { canInput: true }),
  F('m4a', 'MPEG-4 Audio', 'audio', { canInput: true, canOutput: true }),
  F('wma', 'Windows Media Audio', 'audio'),
  F('aiff', 'Audio Interchange File Format', 'audio', { canOutput: true }),
  F('aif', 'Audio Interchange File Format', 'audio'),
  F('amr', 'Adaptive Multi-Rate Audio', 'audio'),
  F('opus', 'Opus Audio', 'audio', { canInput: true }),
  F('ac3', 'Dolby Digital Audio', 'audio'),
  F('dts', 'DTS Coherent Acoustics', 'audio'),
  F('caf', 'Core Audio Format', 'audio'),
  F('au', 'Sun Microsystems Audio', 'audio'),
  F('midi', 'Musical Instrument Digital Interface', 'audio'),
  F('mid', 'Musical Instrument Digital Interface', 'audio'),
  F('mp2', 'MPEG Audio Layer II', 'audio'),
  F('ape', "Monkey's Audio", 'audio'),
  F('wv', 'WavPack Audio', 'audio'),
  F('tta', 'True Audio', 'audio'),
  F('voc', 'Creative Voice File', 'audio'),
  F('gsm', 'GSM Full Rate Audio', 'audio'),
  F('ra', 'RealAudio', 'audio'),
  // VIDEO
  F('mp4', 'MPEG-4 Video', 'video', { canInput: true, canOutput: true }),
  F('mkv', 'Matroska Video', 'video', { canInput: true }),
  F('mov', 'QuickTime Movie', 'video', { canInput: true }),
  F('avi', 'Audio Video Interleave', 'video'),
  F('webm', 'WebM Video', 'video', { canInput: true, canOutput: true }),
  F('wmv', 'Windows Media Video', 'video'),
  F('flv', 'Flash Video', 'video'),
  F('mpeg', 'MPEG Video', 'video'),
  F('mpg', 'MPEG Video', 'video'),
  F('m4v', 'iTunes Video', 'video', { canInput: true }),
  F('3gp', '3GPP Media', 'video', { canInput: true }),
  F('3g2', '3GPP2 Media', 'video'),
  F('ts', 'MPEG Transport Stream', 'video'),
  F('mts', 'MPEG Transport Stream (AVCHD)', 'video'),
  F('m2ts', 'MPEG Transport Stream (BDAV)', 'video'),
  F('vob', 'DVD Video Object', 'video'),
  F('ogv', 'Ogg Video', 'video', { canInput: true }),
  F('asf', 'Advanced Systems Format', 'video'),
  F('rm', 'RealMedia', 'video'),
  F('rmvb', 'RealMedia Variable Bitrate', 'video'),
  F('f4v', 'Flash Video (F4V)', 'video'),
  F('mxf', 'Material Exchange Format', 'video'),
  F('dv', 'Digital Video', 'video'),
  // DOCUMENT
  F('pdf', 'Portable Document Format', 'document', { canOutput: true }),
  F('doc', 'Microsoft Word Document (legacy)', 'document'),
  F('docx', 'Office Open XML Document', 'document', { canInput: true, canOutput: true }),
  F('odt', 'OpenDocument Text', 'document', { canInput: true, canOutput: true }),
  F('rtf', 'Rich Text Format', 'document', { canOutput: true }),
  F('txt', 'Plain Text', 'document', { canInput: true, canOutput: true }),
  F('html', 'HyperText Markup Language', 'document', { canInput: true, canOutput: true }),
  F('htm', 'HyperText Markup Language', 'document', { canInput: true, canOutput: true }),
  F('xml', 'eXtensible Markup Language', 'document', { canInput: true, canOutput: true }),
  F('md', 'Markdown', 'document', { canInput: true, canOutput: true }),
  F('epub', 'Electronic Publication', 'document'),
  F('mobi', 'Mobipocket eBook', 'document'),
  F('azw3', 'Kindle eBook', 'document'),
  F('fb2', 'FictionBook eBook', 'document'),
  F('pdb', 'Palm Database eBook', 'document'),
  F('ps', 'PostScript', 'document'),
  F('xps', 'XML Paper Specification', 'document'),
  F('djvu', 'DjVu Document', 'document'),
  F('tex', 'LaTeX Source', 'document'),
  F('latex', 'LaTeX Source', 'document'),
  // SPREADSHEET
  F('xls', 'Excel Spreadsheet (legacy)', 'spreadsheet'),
  F('xlsx', 'Office Open XML Spreadsheet', 'spreadsheet', { canInput: true, canOutput: true }),
  F('xlsm', 'Excel Macro-Enabled Spreadsheet', 'spreadsheet'),
  F('xlsb', 'Excel Binary Spreadsheet', 'spreadsheet'),
  F('ods', 'OpenDocument Spreadsheet', 'spreadsheet', { canInput: true }),
  F('csv', 'Comma-Separated Values', 'spreadsheet', { canInput: true, canOutput: true }),
  F('tsv', 'Tab-Separated Values', 'spreadsheet', { canInput: true, canOutput: true }),
  F('numbers', 'Apple Numbers', 'spreadsheet'),
  F('dif', 'Data Interchange Format', 'spreadsheet'),
  F('dbf', 'dBASE Table', 'spreadsheet'),
  // PRESENTATION
  F('ppt', 'PowerPoint Presentation (legacy)', 'presentation'),
  F('pptx', 'Office Open XML Presentation', 'presentation'),
  F('pps', 'PowerPoint Slide Show', 'presentation'),
  F('ppsx', 'PowerPoint Slide Show', 'presentation'),
  F('odp', 'OpenDocument Presentation', 'presentation'),
  F('key', 'Apple Keynote', 'presentation'),
  // 3D
  F('obj', 'Wavefront 3D Object', 'model3d', { canInput: true, canOutput: true }),
  F('fbx', 'Autodesk FBX', 'model3d'),
  F('glb', 'Binary glTF', 'model3d', { canInput: true, canOutput: true }),
  F('gltf', 'GL Transmission Format', 'model3d', { canInput: true, canOutput: true }),
  F('stl', 'Stereolithography', 'model3d', { canInput: true, canOutput: true }),
  F('ply', 'Polygon File Format', 'model3d', { canInput: true, canOutput: true }),
  F('usd', 'Universal Scene Description', 'model3d'),
  F('usdz', 'Universal Scene Description (ZIP)', 'model3d'),
  F('dae', 'COLLADA', 'model3d'),
  F('3ds', 'Autodesk 3DS', 'model3d'),
  F('blend', 'Blender Scene', 'model3d'),
  F('abc', 'Alembic Geometry Cache', 'model3d'),
  F('step', 'STEP 3D CAD', 'model3d'),
  F('stp', 'STEP 3D CAD', 'model3d'),
  F('iges', 'IGES CAD', 'model3d'),
  F('igs', 'IGES CAD', 'model3d'),
  F('ifc', 'Industry Foundation Classes', 'model3d'),
  F('wrl', 'VRML Scene', 'model3d'),
  F('x3d', 'X3D Scene', 'model3d'),
  F('off', 'Object File Format', 'model3d'),
  F('amf', 'Additive Manufacturing Format', 'model3d'),
  F('3mf', '3D Manufacturing Format', 'model3d'),
  F('vrm', 'VRM Humanoid Model', 'model3d'),
  // ARCHIVE
  F('zip', 'ZIP Archive', 'archive', { canOutput: true }),
  F('rar', 'RAR Archive', 'archive'),
  F('7z', '7-Zip Archive', 'archive'),
  F('tar', 'Tape Archive', 'archive'),
  F('gz', 'Gzip Compressed', 'archive'),
  F('tgz', 'Gzip Compressed Tar', 'archive'),
  F('bz2', 'Bzip2 Compressed', 'archive'),
  F('xz', 'XZ Compressed', 'archive'),
  F('zst', 'Zstandard Compressed', 'archive'),
  F('cab', 'Cabinet Archive', 'archive'),
  F('iso', 'ISO Disk Image', 'archive'),
  F('arj', 'ARJ Archive', 'archive'),
  F('lzh', 'LHA/LZH Archive', 'archive'),
  // FONT
  F('ttf', 'TrueType Font', 'font', { canInput: true, canOutput: true }),
  F('otf', 'OpenType Font', 'font', { canInput: true, canOutput: true }),
  F('woff', 'Web Open Font Format', 'font', { canInput: true, canOutput: true }),
  F('woff2', 'Web Open Font Format 2', 'font'),
  F('eot', 'Embedded OpenType Font', 'font'),
  F('ttc', 'TrueType Collection', 'font'),
  F('fon', 'Windows Font', 'font'),
  // SUBTITLE
  F('srt', 'SubRip Subtitle', 'subtitle', { canInput: true, canOutput: true }),
  F('vtt', 'WebVTT Subtitle', 'subtitle', { canInput: true, canOutput: true }),
  F('ass', 'Advanced SubStation Alpha', 'subtitle'),
  F('ssa', 'SubStation Alpha', 'subtitle'),
  F('sub', 'MicroDVD Subtitle', 'subtitle'),
  F('sbv', 'YouTube Subtitle', 'subtitle'),
  // DATA
  F('json', 'JSON Data', 'data', { canInput: true, canOutput: true }),
  F('yaml', 'YAML Data', 'data', { canInput: true, canOutput: true }),
  F('yml', 'YAML Data', 'data', { canInput: true, canOutput: true }),
  F('toml', 'TOML Data', 'data', { canInput: true, canOutput: true }),
  F('sql', 'SQL Dump', 'data'),
  F('db', 'Database File', 'data'),
  F('sqlite', 'SQLite Database', 'data'),
  F('parquet', 'Apache Parquet', 'data'),
  F('avro', 'Apache Avro', 'data'),
  F('orc', 'Apache ORC', 'data'),
  F('ndjson', 'Newline-Delimited JSON', 'data', { canInput: true, canOutput: true }),
  // GIS
  F('dwg', 'AutoCAD Drawing', 'gis'),
  F('dxf', 'Drawing Exchange Format', 'gis'),
  F('dgn', 'MicroStation Design', 'gis'),
  F('dwf', 'Design Web Format', 'gis'),
  F('shp', 'Shapefile Geometry', 'gis'),
  F('shx', 'Shapefile Index', 'gis'),
  F('kml', 'Keyhole Markup Language', 'gis', { canInput: true, canOutput: true }),
  F('kmz', 'Keyhole Markup (Zipped)', 'gis', { canInput: true, canOutput: true }),
  F('gpx', 'GPS Exchange Format', 'gis', { canInput: true, canOutput: true }),
  F('gpkg', 'GeoPackage', 'gis'),
  F('geojson', 'GeoJSON', 'gis', { canInput: true, canOutput: true }),
  F('gml', 'Geography Markup Language', 'gis'),
  F('gdb', 'Geodatabase', 'gis'),
];

export const FORMAT_MAP: Map<string, FormatDef> = new Map(FORMATS.map((f) => [f.ext, f]));

export function getFormat(ext: string): FormatDef | undefined {
  return FORMAT_MAP.get(ext.toLowerCase().replace(/^\./, ''));
}

export function categoryOf(ext: string): FormatCategory | undefined {
  return getFormat(ext)?.category;
}

export function categoryLabelKey(cat: FormatCategory): string {
  return `cat.${cat}`;
}

export function formatIcon(cat: FormatCategory): string {
  return CATEGORIES.find((c) => c.id === cat)?.icon ?? 'File';
}

export function formatColor(cat: FormatCategory): string {
  return CATEGORIES.find((c) => c.id === cat)?.color ?? '#91A4C0';
}
