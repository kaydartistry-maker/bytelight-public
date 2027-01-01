// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0.
// Modified by ByteLight.
import type { ChangeEvent, MouseEvent, MutableRefObject, RefObject, TouchEvent } from 'react';
import type { ThemeColors, ThemeConfig } from '../../lib/theme';
import type { OneOffRef } from './one-off-refs';
import type { ClipPick, OpenArtCatalog } from './openart';
import type { AnimateStart } from './use-studio-state';
import type { SoundSetup, SoundWordsSet } from './sound';

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'generate' | 'edit' | 'draw' | 'refs' | 'settings';
export type StudioSection = 'create' | 'looks' | 'spellbook' | 'gif' | 'cutout' | 'gallery';
export type Backend = 'codex' | 'antigravity' | 'openart' | 'mage';
export type DrawTool = 'brush' | 'eraser';
export type AspectRatioValue =
  | 'square' | 'portrait' | 'landscape'
  | '16:9' | '9:16' | '21:9'
  | '2:3' | '3:2' | '4:5' | '5:4' | '3:4' | '4:3'
  | 'custom';

export interface StudioPoint {
  x: number;
  y: number;
}

export interface GeneratedImage {
  id: string;
  src: string;
  prompt: string;
  model: string;
  backend: string;
  width: number;
  height: number;
  timestamp: number;
  folderId?: string;
  aspectRatio?: string;
  /** Legacy alias retained while older gallery metadata is migrated. */
  references?: string[];
  /** Exact drawers supplied to the renderer. */
  referenceDrawers?: string[];
  /** Prompt before Studio appended a style preset. */
  sourcePrompt?: string;
  styleId?: string;
  mediaType?: 'image' | 'video' | 'audio';
  /** Set on what the Sound side made: the room and settings it ran with. */
  sound?: SoundSetup;
  /** Audio Lab's words, kept with the file: written out or timed. */
  words?: SoundWordsSet;
  /** The chat message this asset was posted in, when it came from chat. */
  threadId?: string;
  messageId?: string;
  threadName?: string;
}

export interface StudioFolder {
  id: string;
  name: string;
}

export interface RefDrawer {
  slug: string;
  label: string;
  isDefault: boolean;
  emoji?: string;
  refs: Array<{ filename: string; url: string }>;
  /** Her written physical description of this drawer's person; '' when none. */
  description?: string;
}

export interface StudioAppProps {
  onClose: () => void;
  /** Leave Studio for a chat message (gallery "Go to chat"). */
  onJumpToMessage?: (threadId: string, messageId: string) => void;
  themeConfig: ThemeConfig;
  themeMode: ThemeMode;
}

export interface StudioPanelProps {
  colors: ThemeColors;
  themeMode: ThemeMode;
}

export interface GenerationControlsProps extends StudioPanelProps {
  backend: Backend;
  setBackend: (b: Backend) => void;
  codexModel: string;
  setCodexModel: (m: string) => void;
  agyModel: string;
  setAgyModel: (m: string) => void;
  mageModel: string;
  setMageModel: (m: string) => void;
  openartModel: string;
  setOpenartModel: (m: string) => void;
  size: AspectRatioValue;
  setSize: (s: AspectRatioValue) => void;
  customWidth: number;
  setCustomWidth: (w: number) => void;
  customHeight: number;
  setCustomHeight: (h: number) => void;
  drawers: RefDrawer[];
  selectedSubjects: string[];
  /** Drawers picked as the setting or props (not people). */
  selectedSettings: string[];
  /** One tap on a drawer chip: off -> person -> setting/prop -> off. */
  cycleReference: (slug: string) => void;
  /** Set once her default look has been picked for Create, so choosing
   *  "no look" afterwards sticks for the rest of the visit. */
  defaultLookApplied: MutableRefObject<boolean>;
  /** People cast who go as their description instead of their photos. */
  wordSubjects: string[];
  toggleWords: (slug: string) => void;
  /** Take a drawer out of either role. */
  removeReference: (slug: string) => void;
  oneOffRefs: OneOffRef[];
  setOneOffRefs: (refs: OneOffRef[]) => void;
  addOneOffRefs: (files: File[]) => void;
  showSubjects: boolean;
  setShowSubjects: (v: boolean) => void;
  prompt: string;
  setPrompt: (p: string) => void;
  /** The picked Spellbook look's id ('' for none). */
  selectedStyle: string;
  setSelectedStyle: (s: string) => void;
  /** Open the Spellbook's Looks editor on a new look. */
  onNewLook?: () => void;
  showStylePicker: boolean;
  setShowStylePicker: (v: boolean) => void;
  generating: boolean;
  /** `clip`: the length and quality on screen, for an OpenArt video. */
  handleGenerate: (clip?: ClipPick) => void;
  clipPick: ClipPick;
  setClipPick: (patch: Partial<ClipPick>) => void;
  enhancing: boolean;
  handleEnhance: () => void;
  error: string | null;
  /** OpenArt's live catalog and the owner's starred models. */
  openart: {
    catalog: OpenArtCatalog | null;
    loading: boolean;
    reload: (refresh?: boolean) => Promise<OpenArtCatalog | null>;
    favorites: string[];
    toggleFavorite: (id: string) => void;
  };
  /** One setting picture uploaded just for this render. */
  settingUpload: OneOffRef | null;
  setSettingUpload: (r: OneOffRef | null) => void;
  uploadSettingPicture: (file: File) => Promise<void>;
  animateStart: AnimateStart | null;
  setAnimateStart: (a: AnimateStart | null) => void;
  /** A plain note from the last finished render (e.g. pictures left out). */
  notice: string | null;
}

export interface GenerationResultsProps extends StudioPanelProps {
  currentImage: GeneratedImage | null;
  setViewMode: (m: ViewMode) => void;
  setViewingImage: (img: GeneratedImage | null) => void;
  handleDownload: (img: GeneratedImage) => void;
  setPrompt: (p: string) => void;
}

export interface GalleryPanelProps extends StudioPanelProps {
  history: GeneratedImage[];
  filteredHistory: GeneratedImage[];
  currentImage: GeneratedImage | null;
  selectFromHistory: (img: GeneratedImage) => void;
  clearHistory: () => void;
  historyRef: RefObject<HTMLDivElement | null>;
  folders: StudioFolder[];
  currentFolderId: string | null;
  setCurrentFolderId: (id: string | null) => void;
  drawers: RefDrawer[];
  currentRefFilter: string | null;
  setCurrentRefFilter: (slug: string | null) => void;
  showFolders: boolean;
  setShowFolders: (v: boolean) => void;
  newFolderName: string;
  setNewFolderName: (n: string) => void;
  createFolder: () => void;
  deleteFolder: (id: string) => void;
  viewingImage: GeneratedImage | null;
  setViewingImage: (img: GeneratedImage | null) => void;
  viewerZoom: number;
  setViewerZoom: (z: number) => void;
  viewerPan: StudioPoint;
  setViewerPan: (p: StudioPoint) => void;
  handleDownload: (img: GeneratedImage) => void;
  setCurrentImage: (img: GeneratedImage | null) => void;
  setViewMode: (m: ViewMode) => void;
  setPrompt: (p: string) => void;
  confirmDelete: GeneratedImage | null;
  setConfirmDelete: (img: GeneratedImage | null) => void;
  deleteFromHistory: (id: string) => void;
}

export interface EditPanelProps extends StudioPanelProps {
  currentImage: GeneratedImage;
  crop: StudioPoint;
  setCrop: (c: StudioPoint) => void;
  zoom: number;
  setZoom: (z: number) => void;
  rotation: number;
  setRotation: (r: number) => void;
  brightness: number;
  setBrightness: (v: number) => void;
  contrast: number;
  setContrast: (v: number) => void;
  hue: number;
  setHue: (v: number) => void;
  cropAspect: number;
  setCropAspect: (v: number) => void;
  onCropComplete: (croppedArea: unknown, croppedAreaPixels: unknown) => void;
  resetEditState: () => void;
}

export interface DrawingCanvasProps extends StudioPanelProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  drawTool: DrawTool;
  setDrawTool: (t: DrawTool) => void;
  drawColor: string;
  setDrawColor: (c: string) => void;
  brushSize: number;
  setBrushSize: (s: number) => void;
  drawHistory: string[];
  startDrawing: (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => void;
  draw: (e: MouseEvent<HTMLCanvasElement> | TouchEvent<HTMLCanvasElement>) => void;
  stopDrawing: () => void;
  undoDraw: () => void;
  clearCanvas: () => void;
  sketchToReference: () => Promise<void>;
  sendingSketch: boolean;
  /** The drawer a sketch lands in (the first one), or undefined when none exist. */
  referenceDrawerLabel?: string;
  error: string | null;
}

export interface RefsPanelProps extends StudioPanelProps {
  drawers: RefDrawer[];
  uploadingFor: string | null;
  refInputRefs: MutableRefObject<Record<string, HTMLInputElement | null>>;
  handleRefFileChange: (slug: string, e: ChangeEvent<HTMLInputElement>) => void;
  deleteRefImage: (slug: string, filename: string) => Promise<void>;
  renameDrawer: (slug: string, label: string, emoji?: string) => Promise<boolean>;
  saveDrawerDescription: (slug: string, description: string) => Promise<boolean>;
  deleteDrawer: (slug: string) => Promise<void>;
  newDrawerName: string;
  setNewDrawerName: (v: string) => void;
  createDrawer: () => void;
  creatingDrawer: boolean;
  error: string | null;
}

export interface UseStudioStateParams {
  themeMode: ThemeMode;
  codexModels: Array<{ id: string }>;
  antigravityModels: Array<{ id: string }>;
  openartModels: Array<{ key: string; id: string; media: 'image' | 'video' }>;
  sizePresets: Array<{ value: AspectRatioValue; dims?: string }>;
}
