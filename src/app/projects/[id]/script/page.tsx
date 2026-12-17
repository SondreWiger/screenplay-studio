'use client';

import { useEffect, useState, useRef, useCallback, memo, useMemo, useDeferredValue, Fragment } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { renameScript, deleteScript } from '@/lib/project-actions';
import { MoreMenu, RenameDialog, DeleteScriptDialog } from '@/components/projects/ManageControls';
import { replaceScriptElements } from '@/lib/scripts/replace-elements';
import { isCharacterCue } from '@/lib/scripts/cues';
import { SaveStatus } from '@/components/SaveStatus';
import { flushSyncQueue, getSyncStatus } from '@/lib/offline/queue';
import { sanitizeInlineHtml } from '@/lib/sanitize-html';
import { useScriptStore, useAuthStore, usePresenceStore } from '@/lib/stores';
import { useProjectStore } from '@/lib/stores';
import { usePlaybackStore } from '@/lib/playbackStore';
import { PlaybackController } from './PlaybackController';
import { Button, Modal, Input, Avatar, Textarea, toast } from '@/components/ui';
import logger from '@/lib/logger';
import { cn, timeAgo } from '@/lib/utils';
import { parseFDX, generateFDX, parseFountain, generateFountain } from '@/lib/scripts';
import { isElectronMode } from '@/lib/supabase/electron-client';
import { getCachedSavePath, setCachedSavePath } from '@/lib/local-files';
import { setZenMode } from '@/lib/zen-mode';
import { useElectronMenu } from '@/hooks/useElectronMenu';
import { useWorkTimeTracker } from '@/hooks/useWorkTimeTracker';
import { useAutoSave } from '@/hooks/useAutoSave';
import { FocusTimer } from '@/components/FocusTimer';
import { ScriptStatsPanel } from '@/components/ScriptStatsPanel';
import { VersionPanel } from '@/components/versioning/VersionPanel';
import {
  DEFAULT_VERSION_CONFIG,
  type VersionConfig,
  getAllVersionNames,
  isElementVisible,
  getElementVersions,
  addVersionToMetadata,
  removeVersionFromMetadata,
  removeVersionFromConfig,
  serializeVersionConfig,
  deserializeVersionConfig,
} from '@/lib/versioning';
import { paginateScript } from '@/lib/screenplay-paginator';
import { createScriptDraft, draftStampText, draftStampCSS, draftQrHTML, draftQrCSS } from '@/lib/scripts/drafts';
import { PRINT_REFLOW_SCRIPT, printReflowCSS } from '@/lib/scripts/print-reflow';
import { logWork } from '@/lib/work-tracker';
import { numberLockedScenes, revisionSet, type LockedPage } from '@/lib/pager/lock';
import { pageIndex, groupPages } from '@/lib/pager/editor';
import type { PageLayout } from '@/lib/pager/layout';

// Display Settings — persisted in localStorage
interface DisplaySettings {
  showSceneNumbers: boolean;
  showCharacterHighlights: boolean;
  fontSize: number; // 10-16
  pageWidth: 'narrow' | 'standard' | 'wide';
  showNotes: boolean;
  showRevisionColors: boolean;
  showMinimap: boolean;
  minimapLabels: boolean;
  minimapColors: boolean;
  pageSplitGap: boolean;
}

const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  showSceneNumbers: true,
  showCharacterHighlights: true,
  fontSize: 12,
  pageWidth: 'standard',
  showNotes: true,
  showRevisionColors: true,
  showMinimap: true,
  minimapLabels: true,
  minimapColors: true,
  pageSplitGap: false,
};

function loadDisplaySettings(): DisplaySettings {
  try {
    const saved = localStorage.getItem('ss_display_settings');
    if (saved) return { ...DEFAULT_DISPLAY_SETTINGS, ...JSON.parse(saved) };
  } catch {}
  return DEFAULT_DISPLAY_SETTINGS;
}

function saveDisplaySettings(settings: DisplaySettings) {
  try { localStorage.setItem('ss_display_settings', JSON.stringify(settings)); } catch {}
}

// Character color map — deterministic colors for character names
const CHARACTER_COLORS = [
  { bg: 'bg-blue-500/10', border: 'border-l-blue-400', text: 'text-blue-300', hex: '#60a5fa' },
  { bg: 'bg-emerald-500/10', border: 'border-l-emerald-400', text: 'text-emerald-300', hex: '#34d399' },
  { bg: 'bg-purple-500/10', border: 'border-l-purple-400', text: 'text-purple-300', hex: '#a78bfa' },
  { bg: 'bg-amber-500/10', border: 'border-l-amber-400', text: 'text-amber-300', hex: '#fbbf24' },
  { bg: 'bg-rose-500/10', border: 'border-l-rose-400', text: 'text-rose-300', hex: '#fb7185' },
  { bg: 'bg-cyan-500/10', border: 'border-l-cyan-400', text: 'text-cyan-300', hex: '#22d3ee' },
  { bg: 'bg-pink-500/10', border: 'border-l-pink-400', text: 'text-pink-300', hex: '#f472b6' },
  { bg: 'bg-lime-500/10', border: 'border-l-lime-400', text: 'text-lime-300', hex: '#a3e635' },
  { bg: 'bg-indigo-500/10', border: 'border-l-indigo-400', text: 'text-indigo-300', hex: '#818cf8' },
  { bg: 'bg-orange-500/10', border: 'border-l-orange-400', text: 'text-orange-300', hex: '#fb923c' },
  { bg: 'bg-teal-500/10', border: 'border-l-teal-400', text: 'text-teal-300', hex: '#2dd4bf' },
  { bg: 'bg-fuchsia-500/10', border: 'border-l-fuchsia-400', text: 'text-fuchsia-300', hex: '#e879f9' },
];

function getCharacterColorIndex(name: string): number {
  let hash = 0;
  const normalized = name.toUpperCase().replace(/\s*\(.*?\)\s*$/, '').trim();
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) - hash) + normalized.charCodeAt(i);
    hash = hash & hash;
  }
  return Math.abs(hash) % CHARACTER_COLORS.length;
}

// Collaborator colors for cursors
const COLLAB_COLORS = [
  { bg: 'bg-blue-500/15', border: 'border-blue-400', text: 'text-blue-400', hex: '#60a5fa' },
  { bg: 'bg-emerald-500/15', border: 'border-emerald-400', text: 'text-emerald-400', hex: '#34d399' },
  { bg: 'bg-purple-500/15', border: 'border-purple-400', text: 'text-purple-400', hex: '#a78bfa' },
  { bg: 'bg-amber-500/15', border: 'border-amber-400', text: 'text-amber-400', hex: '#fbbf24' },
  { bg: 'bg-rose-500/15', border: 'border-rose-400', text: 'text-rose-400', hex: '#fb7185' },
  { bg: 'bg-cyan-500/15', border: 'border-cyan-400', text: 'text-cyan-400', hex: '#22d3ee' },
];

interface CollabCursor {
  userId: string;
  name: string;
  colorIdx: number;
}
import type { ScriptElement, ScriptElementType, Script, ScriptDraft, Comment, CommentType, Profile, UserPresence, TitlePageData } from '@/lib/types';
import { ELEMENT_LABELS, REVISION_COLOR_HEX } from '@/lib/types';
import { useTranslation } from '@/components/TranslationProvider';
import { askConfirm } from '@/lib/confirm';

// Constants

const ELEMENT_CYCLE: ScriptElementType[] = [
  'scene_heading', 'act', 'sequence', 'sequence_end', 'action', 'character', 'dialogue', 'parenthetical', 'transition',
];

// YouTube/Content Creator element cycle
const YOUTUBE_ELEMENT_CYCLE: ScriptElementType[] = [
  'chapter_marker', 'hook', 'talking_point', 'broll_note', 'cta', 'sponsor_read',
];

// Audio Drama element cycles — different per format
const AUDIO_DRAMA_ELEMENT_CYCLES: Record<string, ScriptElementType[]> = {
  bbc_radio:      ['scene_heading', 'action', 'character', 'parenthetical', 'dialogue', 'sfx_cue', 'transition'],
  us_radio:       ['act_break', 'announcer', 'action', 'character', 'parenthetical', 'dialogue', 'sound_cue', 'music_cue'],
  starc_standard: ['scene_heading', 'action', 'character', 'parenthetical', 'dialogue', 'sfx_cue', 'music_cue', 'ambience_cue', 'transition'],
  podcast_simple: ['chapter_marker', 'talking_point', 'note'],
};

// Stage Play / Musical Theatre element cycle
const STAGEPLAY_ELEMENT_CYCLE: ScriptElementType[] = [
  'scene_heading', 'act', 'action', 'character', 'dialogue', 'parenthetical', 'transition',
  'song_title', 'lyric', 'dance_direction', 'musical_cue', 'lighting_cue', 'set_direction',
];

// Comic / Graphic Novel element cycle
const COMIC_ELEMENT_CYCLE: ScriptElementType[] = [
  'comic_page', 'comic_panel', 'comic_panel_description', 'character', 'comic_dialogue', 'comic_sfx', 'comic_caption',
];

// Preset palette for sequence blocks shown in the minimap
const SEQUENCE_COLORS = [
  '#6366f1', '#ec4899', '#f59e0b', '#10b981',
  '#3b82f6', '#ef4444', '#8b5cf6', '#14b8a6',
];

// Character extension modifiers shown when user types '(' in a character element
const CHARACTER_MODIFIERS = ["(V.O.)", "(O.S.)", "(O.C.)", "(CONT'D)", "(O.S. CONT'D)", "(V.O. CONT'D)", "(PRE-LAP)"];

// Haptic feedback helper — light tap on supported devices
const haptic = () => {
  try { navigator.vibrate?.(10); } catch {}
};

// Strip HTML tags — used for length-based page/word count (content may now contain <b>/<i>/<u>)
const stripHtml = (html: string) => html.replace(/<[^>]*>/g, '');

// Sanitise rich-text content: keep only safe formatting tags, strip everything else.
// (The old regex kept attributes on allowed tags, so <b onanimationstart=…> ran.)
const sanitizeContentHtml = sanitizeInlineHtml;

// Modern replacement for document.execCommand() — wraps selection in formatting tags
function applyTextFormatting(command: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'removeFormat') {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return;

  const range = sel.getRangeAt(0);
  const tagMap: Record<string, string> = {
    bold: 'b',
    italic: 'i',
    underline: 'u',
    strikethrough: 's',
  };

  if (command === 'removeFormat') {
    const text = range.extractContents();
    range.deleteContents();
    range.insertNode(document.createTextNode(text.textContent || ''));
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }

  const tag = tagMap[command];
  if (!tag) return;

  // Check if selection is already inside the target tag
  const ancestor = range.commonAncestorContainer;
  const ancestorEl = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor as Element : ancestor.parentElement;
  const parentTag = ancestorEl?.closest(tag)?.tagName;
  const alreadyApplied = parentTag?.toLowerCase() === tag;

  if (alreadyApplied) {
    const text = range.extractContents();
    range.deleteContents();
    range.insertNode(document.createTextNode(text.textContent || ''));
  } else {
    const wrapper = document.createElement(tag);
    try {
      range.surroundContents(wrapper);
    } catch {
      const fragment = range.extractContents();
      wrapper.appendChild(fragment);
      range.deleteContents();
      range.insertNode(wrapper);
    }
  }

  sel.removeAllRanges();
  sel.addRange(range);
}

// Audio-drama-aware next element type (Enter key behaviour)
function getAudioNextElementType(type: ScriptElementType, format: string): ScriptElementType {
  if (format === 'bbc_radio' || format === 'starc_standard') {
    switch (type) {
      case 'scene_heading': return 'action';
      case 'action':        return 'character';
      case 'character':     return 'dialogue';
      case 'dialogue':      return 'action';
      case 'parenthetical': return 'dialogue';
      case 'sfx_cue':       return 'action';
      case 'music_cue':     return 'action';
      case 'ambience_cue':  return 'action';
      case 'transition':    return 'scene_heading';
      default:              return 'action';
    }
  }
  if (format === 'us_radio') {
    switch (type) {
      case 'act_break':     return 'action';
      case 'announcer':     return 'action';
      case 'action':        return 'character';
      case 'character':     return 'dialogue';
      case 'dialogue':      return 'action';
      case 'parenthetical': return 'dialogue';
      case 'sound_cue':     return 'action';
      case 'music_cue':     return 'action';
      default:              return 'action';
    }
  }
  if (format === 'podcast_simple') {
    return 'talking_point';
  }
  return 'action';
}

function getNextElementType(current: ScriptElementType): ScriptElementType {
  switch (current) {
    case 'scene_heading': return 'action';
    case 'action': return 'action';
    case 'character': return 'dialogue';
    case 'dialogue': return 'character'; // Enter after dialogue → next character by default
    case 'parenthetical': return 'dialogue';
    case 'transition': return 'scene_heading';
    case 'act': return 'scene_heading';
    case 'sequence': return 'action';
    case 'sequence_end': return 'action';
    // YouTube elements
    case 'chapter_marker': return 'talking_point';
    case 'hook': return 'talking_point';
    case 'talking_point': return 'talking_point';
    case 'broll_note': return 'talking_point';
    case 'cta': return 'talking_point';
    case 'sponsor_read': return 'talking_point';
    // Audio Drama elements
    case 'act_break':     return 'action';
    case 'announcer':     return 'dialogue';
    case 'sfx_cue':       return 'action';
    case 'music_cue':     return 'action';
    case 'ambience_cue':  return 'action';
    case 'sound_cue':     return 'action';
    // Musical Theatre / Stage Play elements
    case 'song_title':      return 'lyric';
    case 'lyric':           return 'lyric';
    case 'dance_direction': return 'action';
    case 'musical_cue':     return 'action';
    case 'lighting_cue':    return 'action';
    case 'set_direction':   return 'action';
    // Comic / Graphic Novel elements
    case 'comic_page':              return 'comic_panel';
    case 'comic_panel':             return 'comic_panel_description';
    case 'comic_panel_description': return 'comic_panel_description'; // multi-paragraph descriptions
    case 'comic_dialogue':          return 'character'; // next speaker
    case 'comic_sfx':               return 'comic_panel_description';
    case 'comic_caption':           return 'comic_panel_description';
    // In comic context, character flows to comic_dialogue (handled by isComic check in handleKeyDown)
    case 'character':               return 'dialogue';
    case 'dialogue':                return 'character';
    default: return 'action';
  }
}

function getElementClass(type: ScriptElementType, isAudioDrama = false, isComic = false): string {
  // Audio drama gets dedicated classes for proper radio-script formatting
  if (isAudioDrama) {
    switch (type) {
      case 'scene_heading':  return 'sp-audio-scene-heading';
      case 'sfx_cue':        return 'sp-sfx-cue';
      case 'music_cue':      return 'sp-music-cue';
      case 'ambience_cue':   return 'sp-ambience-cue';
      case 'sound_cue':      return 'sp-sound-cue';
      case 'act_break':      return 'sp-act-break';
      case 'announcer':      return 'sp-character'; // same indent/uppercase style
      // Shared types fall through to standard below
    }
  }
  switch (type) {
    case 'scene_heading': return 'sp-scene-heading';
    case 'act': return 'sp-act';
    case 'sequence': return 'sp-sequence';
    case 'sequence_end': return 'sp-sequence-end';
    case 'action': return 'sp-action';
    case 'character': return isComic ? 'sp-comic-character' : 'sp-character';
    case 'dialogue': return isComic ? 'sp-comic-dialogue' : 'sp-dialogue';
    case 'parenthetical': return isComic ? 'sp-comic-dialogue' : 'sp-parenthetical';
    case 'transition': return 'sp-transition';
    case 'centered': return 'sp-centered';
    case 'note': return 'sp-note';
    // YouTube elements
    case 'chapter_marker': return 'sp-chapter';
    case 'hook': return 'sp-hook';
    case 'talking_point': return 'sp-talking-point';
    case 'broll_note': return 'sp-broll-note';
    case 'cta': return 'sp-cta';
    case 'sponsor_read': return 'sp-sponsor';
    // Audio drama elements (fallback if isAudioDrama not set)
    case 'sfx_cue':      return 'sp-sfx-cue';
    case 'music_cue':    return 'sp-music-cue';
    case 'ambience_cue': return 'sp-ambience-cue';
    case 'sound_cue':    return 'sp-sound-cue';
    case 'act_break':    return 'sp-act-break';
    case 'announcer':    return 'sp-character';
    // Musical Theatre / Stage Play elements
    case 'song_title':      return 'sp-scene-heading';  // bold centred header
    case 'lyric':           return 'sp-lyrics';         // lyric / verse block
    case 'dance_direction': return 'sp-action';         // italicised action
    case 'musical_cue':     return 'sp-music-cue';
    case 'lighting_cue':    return 'sp-sfx-cue';
    case 'set_direction':   return 'sp-action';
    // Comic / Graphic Novel elements
    case 'comic_page':             return 'sp-comic-page';
    case 'comic_panel':            return 'sp-comic-panel';
    case 'comic_panel_description': return 'sp-comic-panel-desc';
    case 'comic_dialogue':         return 'sp-comic-dialogue';
    case 'comic_sfx':              return 'sp-comic-sfx';
    case 'comic_caption':          return 'sp-comic-caption';
    default: return '';
  }
}

// Screenplay Studio Creator Format (SSCF) 
// A custom script format designed for content creators
const YOUTUBE_FORMAT_GUIDE = {
  title: 'Screenplay Studio Creator Format',
  tagline: 'A structured script format designed for content creators',
  elements: [
    { type: 'chapter_marker', symbol: '#', name: 'Chapter', desc: 'Timestamp & section title. Creates video chapters.' },
    { type: 'hook', symbol: '!', name: 'Hook', desc: 'Opening hook or attention grabber. Keep it punchy!' },
    { type: 'talking_point', symbol: '>', name: 'Script', desc: 'Your main spoken content. What you\'ll say on camera.' },
    { type: 'broll_note', symbol: '[', name: 'Visual', desc: 'B-roll, graphics, or visual cue. What viewers see.' },
    { type: 'cta', symbol: '*', name: 'CTA', desc: 'Call to action. Subscribe, like, comment prompts.' },
    { type: 'sponsor_read', symbol: '$', name: 'Sponsor', desc: 'Sponsored segment with talking points.' },
  ],
  shortcuts: {
    '#': 'chapter_marker',
    '!': 'hook', 
    '>': 'talking_point',
    '[': 'broll_note',
    '*': 'cta',
    '$': 'sponsor_read',
  },
};

function getElementPlaceholder(type: ScriptElementType, isYouTube = false): string {
  switch (type) {
    // Traditional screenplay elements
    case 'scene_heading': return isYouTube ? '# SECTION TITLE' : 'INT./EXT. LOCATION - TIME';
    case 'action': return isYouTube ? 'What you\'ll say or do...' : 'Action...';
    case 'character': return 'CHARACTER NAME';
    case 'dialogue': return 'Dialogue...';
    case 'parenthetical': return '(direction)';
    case 'transition': return 'CUT TO:';
    case 'note': return '[[Note]]';
    case 'sequence': return 'SEQUENCE NAME';
    case 'sequence_end': return 'END SEQUENCE';
    // YouTube/Creator elements
    case 'chapter_marker': return '# Chapter Title (00:00)';
    case 'hook': return '! Hook or attention grabber...';
    case 'talking_point': return '> What you\'ll say on camera...';
    case 'broll_note': return '[ B-roll or visual description ]';
    case 'cta': return '* Call to action...';
    case 'sponsor_read': return '$ SPONSOR: Talking points...';
    // Audio Drama elements
    case 'sfx_cue':      return 'SFX: [Sound effect description]';
    case 'music_cue':    return 'MUSIC: [Music or theme description]';
    case 'ambience_cue': return 'AMBIENCE: [Ambient sound or atmosphere]';
    case 'sound_cue':    return 'SOUND: [Sound effect or FX description]';
    case 'act_break':    return 'ACT ONE:';
    case 'announcer':    return 'ANNOUNCER:';
    // Musical Theatre / Stage Play elements
    case 'song_title':      return 'SONG TITLE';
    case 'lyric':           return 'Lyric line…';
    case 'dance_direction': return '(Dance direction / choreography note)';
    case 'musical_cue':     return 'MUSIC: [Musical cue or theme]';
    case 'lighting_cue':    return 'LIGHTS: [Lighting state or transition]';
    case 'set_direction':   return '(Set or scenic direction)';
    // Comic / Graphic Novel elements
    case 'comic_page':             return 'PAGE 1';
    case 'comic_panel':            return 'Panel 1';
    case 'comic_panel_description': return 'Panel description — what the artist draws...';
    case 'comic_dialogue':         return 'Character dialogue...';
    case 'comic_sfx':              return 'SFX: ¡BOOM!';
    case 'comic_caption':          return 'Caption / narration box...';
    default: return '';
  }
}

// Download helper
function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Focus helper — places cursor at start or end of an element
function focusElement(elementId: string, position: 'start' | 'end' = 'end', attempts = 6) {
  requestAnimationFrame(() => {
    const el = document.getElementById(`el-${elementId}`);
    // A just-added line may not have rendered yet; try again next frame
    if (!el) { if (attempts > 0) focusElement(elementId, position, attempts - 1); return; }
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    if (el.childNodes.length > 0) {
      if (position === 'end') {
        range.selectNodeContents(el);
        range.collapse(false);
      } else {
        range.setStart(el.childNodes[0] || el, 0);
        range.collapse(true);
      }
    } else {
      range.selectNodeContents(el);
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    // Auto-scroll: keep the focused element visible, accounting for mobile keyboard
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const keyboardOffset = window.visualViewport?.offsetTop ?? 0;
    const rect = el.getBoundingClientRect();
    const visibleTop = keyboardOffset;
    const visibleBottom = keyboardOffset + vh;
    if (rect.bottom > visibleBottom - 40 || rect.top < visibleTop + 40) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

// Per-line lookup index. Every LineEditor selects its element from the store on
// each change; a linear find() made that O(lines²) per keystroke on long scripts.
// One Map per elements array, shared by all lines.
const elementIndexCache = new WeakMap<ScriptElement[], Map<string, ScriptElement>>();
function getElementIndex(elements: ScriptElement[]): Map<string, ScriptElement> {
  let index = elementIndexCache.get(elements);
  if (!index) {
    index = new Map(elements.map((e) => [e.id, e]));
    elementIndexCache.set(elements, index);
  }
  return index;
}

const NO_COLLABORATORS: never[] = [];

// Main Page

export default function ScriptEditorPage({ params }: { params: { id: string } }) {
  const { user } = useAuthStore();
  const { t } = useTranslation();
  const scripts = useScriptStore((s) => s.scripts);
  const currentScript = useScriptStore((s) => s.currentScript);
  const elements = useScriptStore((s) => s.elements);
  const setCurrentScript = useScriptStore((s) => s.setCurrentScript);
  const fetchScripts = useScriptStore((s) => s.fetchScripts);
  const fetchElements = useScriptStore((s) => s.fetchElements);
  const saving = useScriptStore((s) => s.saving);
  const undoScript = useScriptStore((s) => s.undo);
  const redoScript = useScriptStore((s) => s.redo);
  const _undoStack = useScriptStore((s) => s._undoStack);
  const _redoStack = useScriptStore((s) => s._redoStack);
  const onlineUsers = usePresenceStore((s) => s.onlineUsers);

  const [showTitlePage, setShowTitlePage] = useState(false);
  const [showNewScript, setShowNewScript] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [sequenceColorModalId, setSequenceColorModalId] = useState<string | null>(null);
  const [formatToolbar, setFormatToolbar] = useState<{ x: number; y: number } | null>(null);
  const [showDrafts, setShowDrafts] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [darkMode, setDarkMode] = useState(true);
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(DEFAULT_DISPLAY_SETTINGS);
  const [showDisplaySettings, setShowDisplaySettings] = useState(false);
  const [showImportExport, setShowImportExport] = useState(false);
  const importExportRef = useRef<HTMLButtonElement>(null);
  const displaySettingsRef = useRef<HTMLButtonElement>(null);
  const titlePageRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [activeElementType, setActiveElementType] = useState<ScriptElementType>('action');
  const [drafts, setDrafts] = useState<ScriptDraft[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);
  const [restoringDraft, setRestoringDraft] = useState(false);
  const [showSaveDraftModal, setShowSaveDraftModal] = useState(false);
  const [draftNameInput, setDraftNameInput] = useState('');
  const [draftNotesInput, setDraftNotesInput] = useState('');
  const [showScriptsSidebar, setShowScriptsSidebar] = useState(false);
  const [showFormatIntro, setShowFormatIntro] = useState(false);
  const [useCreatorFormat, setUseCreatorFormat] = useState(true); // vs plaintext
  const [showFormatReminder, setShowFormatReminder] = useState(() => {
    try { return localStorage.getItem('ss_hide_format_reminder') !== 'true'; } catch { return true; }
  });
  const [showRevisionColorPicker, setShowRevisionColorPicker] = useState(false);
  const revisionColorPickerRef = useRef<HTMLButtonElement>(null);
  const [showMobileTypePicker, setShowMobileTypePicker] = useState(false);
  const [showSceneJump, setShowSceneJump] = useState(false);
  const [zenMode, setZenModeState] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const toggleZenMode = useCallback((active: boolean) => {
    if (active) {
      setShowCommentPanel(false);
      setShowVersionPanel(false);
      setShowSearch(false);
      setShowScriptsSidebar(false);
      setShowImportExport(false);
      setShowDisplaySettings(false);
      setSelectedElementIds(new Set());
    }
    setZenModeState(active);
    setZenMode(active);
  }, []);

  useEffect(() => {
    return () => { setZenMode(false); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        toggleZenMode(!zenMode);
      }
      if (e.key === 'Escape' && zenMode) {
        e.preventDefault();
        toggleZenMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode, toggleZenMode]);

  const applyZenElementType = useCallback((type: ScriptElementType) => {
    const focused = document.activeElement;
    if (focused && focused.id?.startsWith('el-')) {
      const elId = focused.id.replace('el-', '');
      useScriptStore.getState().updateElement(elId, { element_type: type });
    }
    setActiveElementType(type);
  }, []);

  // Detect mobile keyboard open/close via visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      // Keyboard is open when viewport height drops significantly below window height
      const threshold = window.innerHeight * 0.75;
      setKeyboardOpen(vv.height < threshold);
    };
    vv.addEventListener('resize', onResize);
    onResize();
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  // Role awareness: determine if user can edit
  const { members, currentProject } = useProjectStore();
  const currentUserRole = members.find((m) => m.user_id === user?.id)?.role
    || (currentProject?.created_by === user?.id ? 'owner' : 'viewer');
  const canEdit = currentUserRole !== 'viewer' && !currentScript?.locked;
  const canLock = currentUserRole === 'owner' || currentUserRole === 'admin';

  useWorkTimeTracker({ projectId: params.id, context: 'script', disabled: !canEdit });

  // Detect YouTube/Content Creator project
  const isContentCreator = useMemo(() => {
    const projectType = currentProject?.project_type;
    const scriptType = currentProject?.script_type;
    return ['youtube', 'tiktok', 'podcast', 'educational', 'livestream'].includes(projectType || '') ||
           ['youtube', 'tiktok'].includes(scriptType || '');
  }, [currentProject]);

  // Detect Audio Drama project and determine format
  const audioFormat = currentProject?.format ?? '';
  const isAudioDrama = useMemo(() => {
    return ['bbc_radio', 'us_radio', 'starc_standard'].includes(audioFormat) ||
           currentProject?.project_type === 'audio_drama';
  }, [audioFormat, currentProject?.project_type]);

  // Detect Stage Play / Musical Theatre project
  const isStagePlay = useMemo(() => {
    return currentProject?.project_type === 'stage_play' ||
           currentProject?.script_type === 'stageplay';
  }, [currentProject?.project_type, currentProject?.script_type]);

  // Detect Comic / Graphic Novel project
  const isComic = useMemo(() => {
    if (currentProject?.script_type === 'comic') return true;
    return elements.some(e =>
      e.element_type === 'comic_page' || e.element_type === 'comic_panel' ||
      e.element_type === 'comic_panel_description' || e.element_type === 'comic_dialogue' ||
      e.element_type === 'comic_sfx' || e.element_type === 'comic_caption'
    );
  }, [currentProject?.script_type, elements]);

  const resolvedAudioFormat = useMemo(() => {
    if (!isAudioDrama) return '';
    return ['bbc_radio', 'us_radio', 'starc_standard'].includes(audioFormat)
      ? audioFormat : 'starc_standard';
  }, [isAudioDrama, audioFormat]);

  const audioElementCycle = useMemo((): ScriptElementType[] => {
    if (!isAudioDrama) return [];
    return AUDIO_DRAMA_ELEMENT_CYCLES[resolvedAudioFormat] ?? AUDIO_DRAMA_ELEMENT_CYCLES.starc_standard;
  }, [isAudioDrama, resolvedAudioFormat]);

  // Element cycle based on project type
  const elementCycle = isContentCreator ? YOUTUBE_ELEMENT_CYCLE
    : isAudioDrama ? audioElementCycle
    : isStagePlay ? STAGEPLAY_ELEMENT_CYCLE
    : isComic ? COMIC_ELEMENT_CYCLE
    : ELEMENT_CYCLE;

  // Inline comments
  const [scriptComments, setScriptComments] = useState<(Comment & { profile?: Profile })[]>([]);
  const [commentPanelElement, setCommentPanelElement] = useState<string | null>(null); // element id
  const [showCommentPanel, setShowCommentPanel] = useState(false);
  const [newCommentText, setNewCommentText] = useState('');
  const [newCommentType, setNewCommentType] = useState<CommentType>('note');
  const [postingComment, setPostingComment] = useState(false);

  const [characterVoices, setCharacterVoices] = useState<Record<string, string>>({});
  
  useEffect(() => {
    const fetchVoices = async () => {
      const supabase = createClient();
      const { data } = await supabase.from('characters').select('name, stats').eq('project_id', params.id);
      if (data) {
        const map: Record<string, string> = {};
        data.forEach(c => {
          if (c.stats?.fish_audio_voice_id) map[c.name.toUpperCase()] = c.stats.fish_audio_voice_id;
        });
        setCharacterVoices(map);
      }
    };
    fetchVoices();
  }, [params.id]);

  // Versioned Story Editing
  const [showVersionPanel, setShowVersionPanel] = useState(false);
  const [versionConfig, setVersionConfig] = useState<VersionConfig>(DEFAULT_VERSION_CONFIG);
  const [selectedElementIds, setSelectedElementIds] = useState<Set<string>>(new Set());
  const selectedElementId = useScriptStore((s) => s.selectedElementId);
  const versionSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const versionConfigRef = useRef<VersionConfig>(DEFAULT_VERSION_CONFIG);
  // Keep ref in sync so export callbacks (with empty deps) can read current config
  useEffect(() => { versionConfigRef.current = versionConfig; }, [versionConfig]);

  // Map: element_id → comment count (for badge display)
  const commentCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    scriptComments.forEach((c) => {
      map[c.entity_id] = (map[c.entity_id] || 0) + 1;
    });
    return map;
  }, [scriptComments]);

  // Title page: save a single field on blur
  const saveTitlePageField = useCallback(async (
    field: keyof TitlePageData,
    value: string,
  ) => {
    if (!currentScript) return;
    const updated: TitlePageData = { ...(currentScript.title_page_data || {}), [field]: value || undefined };
    const supabase = createClient();
    await supabase.from('scripts').update({ title_page_data: updated }).eq('id', currentScript.id);
    setCurrentScript({ ...currentScript, title_page_data: updated });
  }, [currentScript, setCurrentScript]);

  const fetchScriptComments = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from('comments')
      .select('*, profile:profiles!created_by(*)')
      .eq('project_id', params.id)
      .eq('entity_type', 'script_element')
      .order('created_at', { ascending: true });
    setScriptComments(data || []);
  }, [params.id]);

  // Subscribe to comments via realtime
  useEffect(() => {
    fetchScriptComments();
    const supabase = createClient();
    const channel = supabase.channel(`script-comments:${params.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comments', filter: `project_id=eq.${params.id}` }, () => {
        fetchScriptComments();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [params.id, fetchScriptComments]);

  const handlePostScriptComment = async (elementId: string) => {
    if (!newCommentText.trim() || !user) return;
    setPostingComment(true);
    const supabase = createClient();
    await supabase.from('comments').insert({
      project_id: params.id,
      entity_type: 'script_element',
      entity_id: elementId,
      parent_id: null,
      content: newCommentText.trim(),
      comment_type: newCommentType,
      created_by: user.id,
    });
    setNewCommentText('');
    setNewCommentType('note');
    setPostingComment(false);
  };

  const handleReplyScriptComment = async (parentId: string, content: string, type: CommentType) => {
    if (!user) return;
    const supabase = createClient();
    const parentComment = scriptComments.find(c => c.id === parentId);
    await supabase.from('comments').insert({
      project_id: params.id,
      entity_type: 'script_element',
      entity_id: parentComment?.entity_id || commentPanelElement || '',
      parent_id: parentId,
      content,
      comment_type: type,
      created_by: user.id,
    });
  };

  const handleResolveComment = async (id: string) => {
    const supabase = createClient();
    await supabase.from('comments').update({ is_resolved: true, resolved_by: user?.id }).eq('id', id);
    fetchScriptComments();
  };

  const handleDeleteComment = async (id: string) => {
    if (!(await askConfirm('Delete this comment?'))) return;
    const supabase = createClient();
    await supabase.from('comments').delete().eq('id', id);
    fetchScriptComments();
  };

  const openCommentPanel = useCallback((elementId: string) => {
    setCommentPanelElement(elementId);
    setShowCommentPanel(true);
    setNewCommentText('');
  }, []);

  // Forced refresh in place: episodes/overview create and delete scripts outside the store.
  useEffect(() => { fetchScripts(params.id, { force: true }); }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Guard against stale currentScript from a previously-viewed project
  useEffect(() => {
    if (currentScript && currentScript.project_id === params.id) {
      fetchElements(currentScript.id);
      loadDrafts();
    }
  }, [currentScript?.id]);

  // Honor ?script_id= param — jump to a specific episode when linked from Episodes page
  const searchParams = useSearchParams();
  const scriptIdParam = searchParams.get('script_id');
  useEffect(() => {
    if (!scriptIdParam || scripts.length === 0) return;
    const target = scripts.find((s) => s.id === scriptIdParam);
    if (target && target.id !== currentScript?.id) {
      setCurrentScript(target);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptIdParam, scripts.length]);

  // Jump to element from command palette (?element=<id>)
  const elementParam = searchParams.get('element');
  useEffect(() => {
    if (!elementParam || elements.length === 0) return;
    // Small delay to let the DOM render
    const tid = setTimeout(() => {
      const el = document.getElementById(`el-${elementParam}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        // Briefly highlight the element
        el.style.outline = '2px solid #FF5F1F';
        el.style.borderRadius = '4px';
        setTimeout(() => { el.style.outline = ''; el.style.borderRadius = ''; }, 1800);
        // Clean the URL param without a navigation
        const url = new URL(window.location.href);
        url.searchParams.delete('element');
        window.history.replaceState({}, '', url.toString());
      }
    }, 300);
    return () => clearTimeout(tid);
  }, [elementParam, elements.length]);
  
  // Show format intro for content creator projects (once per project)
  useEffect(() => {
    if (isContentCreator && currentScript) {
      const key = `sscf_intro_seen_${params.id}`;
      const seen = localStorage.getItem(key);
      if (!seen) {
        setShowFormatIntro(true);
      }
      // Load user's format preference
      const formatPref = localStorage.getItem(`sscf_use_format_${params.id}`);
      if (formatPref !== null) {
        setUseCreatorFormat(formatPref === 'true');
      }
    }
  }, [isContentCreator, currentScript, params.id]);

  const dismissFormatIntro = (useFormat: boolean) => {
    localStorage.setItem(`sscf_intro_seen_${params.id}`, 'true');
    localStorage.setItem(`sscf_use_format_${params.id}`, String(useFormat));
    setUseCreatorFormat(useFormat);
    setShowFormatIntro(false);
  };

  const loadDrafts = async () => {
    if (!currentScript) return;
    const supabase = createClient();
    const { data } = await supabase.from('script_drafts')
      .select('*')
      .eq('script_id', currentScript.id)
      .order('draft_number', { ascending: false });
    setDrafts(data || []);
  };

  const handleSaveDraft = () => {
    if (!currentScript) return;
    setDraftNameInput(`Draft ${drafts.length + 1}`);
    setDraftNotesInput('');
    setShowSaveDraftModal(true);
  };

  // Freeze editing (read-only for everyone). Not the production lock: that one
  // freezes scene numbers and pages, lives on the Revisions page, and is Pro.
  const handleToggleLock = async () => {
    if (!currentScript || !canLock) return;
    const supabase = createClient();
    const newLocked = !currentScript.locked;
    const { error } = await supabase.from('scripts').update({
      locked: newLocked,
      locked_by: newLocked ? user?.id : null,
    }).eq('id', currentScript.id);
    if (error) { toast.error(newLocked ? 'Could not freeze the script' : 'Could not unfreeze the script'); return; }
    setCurrentScript({ ...currentScript, locked: newLocked });
  };

  const handleSetRevisionColor = async (color: import('@/lib/types').RevisionColor) => {
    if (!currentScript) return;
    const supabase = createClient();
    const { error } = await supabase.from('scripts').update({ revision_color: color }).eq('id', currentScript.id);
    if (!error) setCurrentScript({ ...currentScript, revision_color: color });
    setShowRevisionColorPicker(false);
  };

  const confirmSaveDraft = async () => {
    if (!currentScript) return;
    setSavingDraft(true);
    setShowSaveDraftModal(false);
    const supabase = createClient();
    await supabase.rpc('save_script_draft', {
      p_script_id: currentScript.id,
      p_draft_name: draftNameInput.trim() || `Draft ${drafts.length + 1}`,
      p_notes: draftNotesInput.trim() || null,
    });
    await loadDrafts();
    setSavingDraft(false);
  };

  const handleRestoreDraft = async (draftId: string, draftName: string) => {
    if (!(await askConfirm(`Restore "${draftName}"? Current state will be auto-saved first.`))) return;
    setRestoringDraft(true);
    const supabase = createClient();
    await supabase.rpc('restore_script_draft', { p_draft_id: draftId });
    if (currentScript) fetchElements(currentScript.id);
    await loadDrafts();
    setRestoringDraft(false);
  };

  // Character names for autocomplete
  const characterNamesRef = useRef<string[]>([]);
  const characterNames = useMemo(() => {
    const names = new Set<string>();
    elements.forEach((e) => {
      if (e.element_type === 'character' && e.content?.trim()) {
        // Strip modifier suffixes like (CONT'D), (V.O.), (O.S.) before deduplicating
        // so "BOB" and "BOB (CONT'D)" both resolve to just "BOB" in suggestions
        const clean = e.content.trim().toUpperCase().replace(/\s*\([^)]*\)\s*$/, '').trim();
        if (clean) names.add(clean);
      }
    });
    const next = Array.from(names).sort();
    // Keep the previous array while the set of names is unchanged, so every
    // line (which receives this for autocomplete) doesn't re-render per edit.
    const prev = characterNamesRef.current;
    if (prev.length === next.length && prev.every((n, i) => n === next[i])) return prev;
    characterNamesRef.current = next;
    return next;
  }, [elements]);

  // Character color map — assigns stable colors to each character
  const characterColorMap = useMemo(() => {
    const map: Record<string, number> = {};
    characterNames.forEach((name) => {
      map[name] = getCharacterColorIndex(name);
    });
    return map;
  }, [characterNames]);

  // Load display settings from localStorage
  useEffect(() => {
    setDisplaySettings(loadDisplaySettings());
  }, []);

  // Save display settings when changed
  const updateDisplaySettings = useCallback((updates: Partial<DisplaySettings>) => {
    setDisplaySettings((prev) => {
      const next = { ...prev, ...updates };
      saveDisplaySettings(next);
      return next;
    });
  }, []);

  // Load version config from script metadata when script changes
  useEffect(() => {
    const config = (currentScript?.metadata ?? {}).version_config;
    setVersionConfig(deserializeVersionConfig(config));
  }, [currentScript?.id]);

  // Save version config to scripts.metadata (debounced 800ms)
  const saveVersionConfig = useCallback((config: VersionConfig) => {
    if (!currentScript?.id) return;
    if (versionSaveRef.current) clearTimeout(versionSaveRef.current);
    versionSaveRef.current = setTimeout(async () => {
      const supabase = createClient();
      await supabase.from('scripts').update({
        metadata: { ...(currentScript.metadata ?? {}), version_config: serializeVersionConfig(config) },
      }).eq('id', currentScript.id);
    }, 800);
  }, [currentScript?.id, currentScript?.metadata]);

  const handleVersionConfigChange = useCallback((config: VersionConfig) => {
    setVersionConfig(config);
    saveVersionConfig(config);
  }, [saveVersionConfig]);

  /** Tag all selected elements with a version name */
  const handleTagSelectedElements = useCallback((version: string) => {
    const ids = Array.from(selectedElementIds);
    if (ids.length === 0) { toast.warning('Select elements first (⌘+click).'); return; }
    ids.forEach((id) => {
      const el = elements.find((e) => e.id === id);
      if (el) useScriptStore.getState().updateElement(id, { metadata: addVersionToMetadata(el.metadata ?? {}, version) });
    });
  }, [selectedElementIds, elements]);

  /** Remove version tag from all selected elements */
  const handleUntagSelectedElements = useCallback((version: string) => {
    const ids = Array.from(selectedElementIds);
    if (ids.length === 0) return;
    ids.forEach((id) => {
      const el = elements.find((e) => e.id === id);
      if (el) useScriptStore.getState().updateElement(id, { metadata: removeVersionFromMetadata(el.metadata ?? {}, version) });
    });
  }, [selectedElementIds, elements]);

  /** Create a new named version (adds to config.known, persists) */
  const handleCreateVersion = useCallback((name: string) => {
    const known = [...(versionConfig.known ?? [])];
    if (!known.includes(name)) {
      handleVersionConfigChange({ ...versionConfig, known: [...known, name] });
    }
  }, [versionConfig, handleVersionConfigChange]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDeleteVersion = useCallback((name: string) => {
    // 1. Remove from config (known + disabled)
    handleVersionConfigChange(removeVersionFromConfig(versionConfig, name));
    // 2. Untag all elements that carry this version
    const tagged = elements.filter((el) => getElementVersions(el).includes(name));
    for (const el of tagged) {
      const nextMeta = removeVersionFromMetadata(el.metadata ?? {}, name);
      useScriptStore.getState().updateElement(el.id, { metadata: nextMeta });
    }
  }, [versionConfig, elements, handleVersionConfigChange]); // eslint-disable-line react-hooks/exhaustive-deps

  // CMD+A: select all elements when focus is not inside a contentEditable
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
        const active = document.activeElement as HTMLElement;
        if (active?.isContentEditable) return; // let browser handle text selection in editor
        e.preventDefault();
        setSelectedElementIds(new Set(elements.map((el) => el.id)));
      }
      // ESC clears selection
      if (e.key === 'Escape' && selectedElementIds.size > 0) {
        setSelectedElementIds(new Set());
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [elements, selectedElementIds.size]);

  // Paginate elements into hard pages using the shared screenplay-paginator.
  // Returns both the ordered pages array (for rendering) and a quick-lookup map.
  const scriptPageSize = (currentProject?.page_size as 'letter' | 'a4') || 'letter';
  // Screenplays use the one 4.0 pager (Final Draft rules, locked A-pages), the same
  // one the server prints with, so the pages here are the pages everyone gets.
  // It runs on a deferred copy of the script so typing never waits for it.
  const usesFinalDraftPager = !isAudioDrama && !isStagePlay && !isComic;
  const deferredElements = useDeferredValue(elements);
  const lockedPages = (currentScript?.locked_at ? (currentScript as { locked_pages?: LockedPage[] | null }).locked_pages : null) ?? null;
  const lockedLayout = (currentScript as { locked_layout?: PageLayout | null } | null)?.locked_layout ?? null;
  const fdIndex = useMemo(
    () => (usesFinalDraftPager ? pageIndex(deferredElements, scriptPageSize, lockedPages ? { pages: lockedPages, layout: lockedLayout } : null) : null),
    [usesFinalDraftPager, deferredElements, scriptPageSize, lockedPages, lockedLayout],
  );
  const paginatorResult = useMemo(() => {
    if (fdIndex) {
      const r = groupPages(elements, fdIndex);
      return { pages: r.pages, elementPageMap: r.elementPageMap, elementPageLabel: r.elementPageLabel as Record<string, string> | null, pageCount: r.pageCount };
    }
    const r = paginateScript(elements, scriptPageSize);
    return { pages: r.pages.map((p) => ({ ...p, label: String(p.pageNum) })), elementPageMap: r.elementPageMap, elementPageLabel: null as Record<string, string> | null, pageCount: r.pages.length };
  }, [fdIndex, elements, scriptPageSize]);
  const elementPages = paginatorResult.elementPageMap;
  const elementPageLabels = paginatorResult.elementPageLabel;

  const sceneHeadings = elements.filter((e) => e.element_type === 'scene_heading');
  const chapterMarkers = elements.filter((e) => e.element_type === 'chapter_marker');
  const actBreaks = elements.filter((e) => e.element_type === 'act_break');

  // Map scene_heading element IDs → sequential scene number (use existing scene_number if set, otherwise auto-index)
  // Production-locked: numbers are frozen, new scenes get A-numbers (12A) the way the server prints them.
  const productionLocked = !!currentScript?.locked_at;
  const sceneNumberMap = useMemo(() => {
    const map: Record<string, string> = {};
    if (productionLocked) {
      const numbered = numberLockedScenes(elements.map((e) => ({ id: e.id, type: e.element_type as string, sceneNumber: e.scene_number || null })));
      for (const e of numbered) if (e.type === 'scene_heading' && e.sceneNumber) map[e.id] = e.sceneNumber;
      return map;
    }
    let autoIndex = 0;
    for (const el of elements) {
      if (el.element_type === 'scene_heading') {
        autoIndex++;
        map[el.id] = el.scene_number || String(autoIndex);
      }
    }
    return map;
  }, [elements, productionLocked]);

  // Comic: map comic_page IDs → page number, comic_panel IDs → panel number (within current page)
  const comicNumberMap = useMemo(() => {
    const map: Record<string, string> = {};
    let pageNum = 0;
    let panelNum = 0;
    for (const el of elements) {
      if (el.element_type === 'comic_page') {
        pageNum++;
        panelNum = 0;
        map[el.id] = `P${pageNum}`;
      } else if (el.element_type === 'comic_panel') {
        panelNum++;
        map[el.id] = `${pageNum}.${panelNum}`;
      }
    }
    return map;
  }, [elements]);

  const totalPages = paginatorResult.pageCount || 1;

  // Auto-track pages written per session
  // Captures the page count when the user first lands on the script, then
  // logs the delta when they leave.  Only fires if the user can actually edit.
  const startPageCountRef = useRef<number | null>(null);
  const currentPageCountRef = useRef(totalPages);
  currentPageCountRef.current = totalPages;
  const sessionStartRef = useRef<number>(Date.now());
  const startWordCountRef = useRef<number | null>(null);
  const currentWordCountRef = useRef(0);

  useEffect(() => {
    if (!canEdit || elements.length === 0) return;
    // Set baseline only once, after the script has loaded (elements > 0)
    if (startPageCountRef.current === null) {
      startPageCountRef.current = currentPageCountRef.current;
      startWordCountRef.current = currentWordCountRef.current;
    }
  }, [elements.length > 0, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!canEdit) return;
    sessionStartRef.current = Date.now();
    return () => {
      const pagesStart = startPageCountRef.current;
      if (pagesStart === null) return;
      const pagesEnd = currentPageCountRef.current;
      const pagesWritten = Math.max(0, pagesEnd - pagesStart);
      // Net words added this session (feeds the dashboard Writing Goal widget,
      // which previously always showed 0 because words were never logged)
      const wordsWritten = Math.max(0, currentWordCountRef.current - (startWordCountRef.current ?? currentWordCountRef.current));
      const sessionMinutes = Math.round((Date.now() - sessionStartRef.current) / 60000);
      // Only log if there's something meaningful to report
      if (pagesWritten > 0 || wordsWritten > 0 || sessionMinutes >= 2) {
        logWork({
          projectId: params.id,
          pagesWritten,
          wordsWritten,
          sessionMinutes,
        });
      }
    };
  }, [canEdit, params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Word count
  const wordCount = useMemo(() => {
    return elements.reduce((count, el) => {
      return count + stripHtml(el.content || '').split(/\s+/).filter(Boolean).length;
    }, 0);
  }, [elements]);
  currentWordCountRef.current = wordCount;

  // Auto-save to disk in Electron mode via IPC heartbeat
  useAutoSave();
  // All version names present in this script (known + detected from elements)
  const allVersions = useMemo(() => getAllVersionNames(elements, versionConfig), [elements, versionConfig]);

  // Versions that ALL currently selected elements share (for panel tag/untag state)
  const selectedVersions = useMemo(() => {
    const ids = Array.from(selectedElementIds);
    if (ids.length === 0) return [];
    const selectedEls = elements.filter((e) => ids.includes(e.id));
    if (selectedEls.length === 0) return [];
    const first = getElementVersions(selectedEls[0]);
    return first.filter((v) => selectedEls.every((el) => getElementVersions(el).includes(v)));
  }, [selectedElementIds, elements]);

  const filteredElements = useMemo(() => {
    if (!searchQuery) return elements;
    return elements.filter((e) => (e.content || '').toLowerCase().includes(searchQuery.toLowerCase()));
  }, [elements, searchQuery]);

  // Other users viewing the script
  const scriptUsers = onlineUsers.filter(
    (u) => u.current_page === 'script' && u.user_id !== user?.id
  );

  // Build a map: elementId → array of collaborators focused on it
  const collabMap = useMemo(() => {
    const map: Record<string, CollabCursor[]> = {};
    scriptUsers.forEach((u, i) => {
      const presence = u as UserPresence & { focused_element_id?: string; full_name?: string; email?: string; avatar_url?: string };
      const focusedId = presence.focused_element_id;
      if (!focusedId) return;
      if (!map[focusedId]) map[focusedId] = [];
      map[focusedId].push({
        userId: u.user_id,
        name: presence.full_name || presence.email || 'User',
        colorIdx: i % COLLAB_COLORS.length,
      });
    });
    return map;
  }, [scriptUsers]);

  // Collapsed sequence state
  const [collapsedSequences, setCollapsedSequences] = useState<Set<string>>(new Set());
  const toggleCollapseSequence = useCallback((id: string) => {
    setCollapsedSequences((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, []);

  // Floating format toolbar: show when user selects text inside a script element
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) { setFormatToolbar(null); return; }
      const anchor = sel.anchorNode;
      const inside = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('.sp-element');
      if (!inside) { setFormatToolbar(null); return; }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0) { setFormatToolbar(null); return; }
      setFormatToolbar({ x: rect.left + rect.width / 2, y: rect.top });
    };
    document.addEventListener('selectionchange', handleSelectionChange, { passive: true });
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  // Map element ID → nearest enclosing sequence colour (for side stripe)
  const sequenceColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    const stack: { id: string; color: string }[] = [];
    elements.forEach((el) => {
      if (el.element_type === 'sequence') {
        const color = (el.metadata?.color as string) || '';
        if (color) { map[el.id] = color; stack.push({ id: el.id, color }); }
      } else if (el.element_type === 'sequence_end') {
        if (stack.length > 0) { map[el.id] = stack[stack.length - 1].color; stack.pop(); }
      } else if (stack.length > 0) {
        map[el.id] = stack[stack.length - 1].color;
      }
    });
    return map;
  }, [elements]);

  // Set of element IDs hidden inside collapsed sequences
  const collapsedElementIds = useMemo(() => {
    const hidden = new Set<string>();
    let inCollapsed: string | null = null;
    elements.forEach((el) => {
      if (el.element_type === 'sequence' && collapsedSequences.has(el.id)) {
        inCollapsed = el.id;
      } else if (inCollapsed) {
        if (el.element_type === 'sequence_end') { hidden.add(el.id); inCollapsed = null; }
        else hidden.add(el.id);
      }
    });
    return hidden;
  }, [elements, collapsedSequences]);

  // Count of hidden elements per collapsed sequence (for the stub label)
  const collapsedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let currentId: string | null = null;
    elements.forEach((el) => {
      if (el.element_type === 'sequence' && collapsedSequences.has(el.id)) {
        currentId = el.id; counts[el.id] = 0;
      } else if (currentId) {
        if (el.element_type === 'sequence_end') currentId = null;
        else counts[currentId] = (counts[currentId] || 0) + 1;
      }
    });
    return counts;
  }, [elements, collapsedSequences]);

  // Toolbar add
  const handleToolbarAdd = async (type: ScriptElementType) => {
    const store = useScriptStore.getState();
    const auth = useAuthStore.getState();
    if (!store.currentScript || !auth.user) return;
    const maxOrder = store.elements.length > 0 ? Math.max(...store.elements.map((e) => e.sort_order)) : 0;
    const newEl = await store.addElement({
      script_id: store.currentScript.id,
      element_type: type,
      content: '',
      sort_order: maxOrder + 1,
      created_by: auth.user.id,
      last_edited_by: auth.user.id,
    });
    if (newEl) {
      setActiveElementType(type);
      focusElement(newEl.id);
    }
  };

  // PDF Export
  const handleExportPDF = useCallback(async () => {
    const store = useScriptStore.getState();
    const script = store.currentScript;
    // Filter by active version config (disabled versions excluded)
    const els = store.elements.filter((e) => isElementVisible(e, versionConfigRef.current.disabled));
    if (!script) return;

    // Open the window before any await, or the popup blocker steps in.
    const win = window.open('', '_blank');
    if (!win) {
      toast.warning('Please allow popups to export PDF.');
      return;
    }
    win.document.write('<!DOCTYPE html><title>Preparing…</title><p style="font-family:sans-serif;color:#666;padding:2em">Preparing your script…</p>');

    // Every print gets a tracked draft code, stamped at the foot of each page.
    // If that fails (offline, desktop-only project) the script still prints.
    let stamp = '';
    let qrHTML = '';
    try {
      const draft = await createScriptDraft(script.id, { source: 'print', format: 'pdf' });
      stamp = draftStampText(draft);
      // The front page also gets a QR code that opens this print's info
      if (useProjectStore.getState().currentProject?.print_qr_code !== false) qrHTML = await draftQrHTML(draft);
      toast.success(`Printed as draft ${draft.code}`);
    } catch (err) {
      console.warn('Could not register printed draft:', err);
    }
    const stampHTML = stamp ? `<div class="draft-stamp">${stamp}</div>` : '';

    const titlePage = script.title_page_data || ({} as TitlePageData);
    const hasTitlePage = titlePage.title || titlePage.author;

    // Build element HTML
    const elementHTML = (el: ScriptElement) => {
      const content = el.content || ''; // content may contain safe HTML formatting tags (<b>/<i>/<u>)
      const cls = el.element_type.replace('_', '-');
      if (el.is_omitted) return '';
      return `<div class="el el-${cls}">${content}</div>`;
    };

    // Paginate using the shared screenplay-paginator utility
    const exportPageSize = (useProjectStore.getState().currentProject?.page_size as 'letter' | 'a4') || 'letter';
    const { pages: paginatedPages } = paginateScript(els, exportPageSize);

    const pageHTML = paginatedPages.map((page, i) => `
      <div class="page">
        <div class="page-content">${page.elements.map(elementHTML).join('')}</div>
        <div class="page-number">${i + 1}.</div>
        ${i === 0 && !hasTitlePage ? qrHTML : ''}
        ${stampHTML}
      </div>
    `).join('');

    const titlePageHTML = hasTitlePage ? `
      <div class="page title-page">
        <div class="page-content">
          <div class="title-center">
            ${titlePage.project_logo_url ? `<img src="${titlePage.project_logo_url}" class="tp-project-logo" alt="" />` : ''}
            ${titlePage.title ? `<div class="tp-title">${titlePage.title}</div>` : ''}
            ${titlePage.credit ? `<div class="tp-credit">${titlePage.credit}</div>` : ''}
            ${titlePage.author ? `<div class="tp-author">${titlePage.author}</div>` : ''}
            ${titlePage.source ? `<div class="tp-source">${titlePage.source}</div>` : ''}
          </div>
          <div class="title-bottom" style="display: flex; justify-content: space-between; align-items: flex-end; width: 100%;">
            <div class="title-bottom-left">
              ${(titlePage.company_logo_url || titlePage.company_name) ? `<div class="tp-company">${titlePage.company_logo_url ? `<img src="${titlePage.company_logo_url}" class="tp-company-logo" alt="" />` : ''}${titlePage.company_name ? `<div class="tp-company-name">${titlePage.company_name}</div>` : ''}</div>` : ''}
              ${titlePage.draft_date ? `<div class="tp-info">${titlePage.draft_date}</div>` : ''}
              ${titlePage.contact ? `<div class="tp-info">${titlePage.contact}</div>` : ''}
              ${titlePage.copyright ? `<div class="tp-info">${titlePage.copyright}</div>` : ''}
            </div>
            ${titlePage.notes ? `<div class="title-bottom-right" style="text-align: right; font-size: 10pt; max-width: 160pt; white-space: pre-wrap;">${titlePage.notes}</div>` : ''}
          </div>
        </div>
        ${qrHTML}
        ${stampHTML}
      </div>
    ` : '';

    const pageHeight = exportPageSize === 'a4' ? '297mm' : '11in';

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${script.title || 'Screenplay'} - Export</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Courier+Prime:ital,wght@0,400;0,700;1,400;1,700&display=swap');

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: 'Courier Prime', 'Courier New', Courier, monospace;
    font-size: 12pt;
    line-height: 1;
    color: black;
    background: white;
  }

  .page {
    width: ${exportPageSize === 'a4' ? '210mm' : '8.5in'};
    min-height: ${exportPageSize === 'a4' ? '297mm' : '11in'};
    padding: ${exportPageSize === 'a4' ? '25mm 25mm 25mm 37mm' : '1in 1in 1in 1.5in'};
    position: relative;
    page-break-after: always;
    break-after: page;
    margin: 0 auto;
  }
  .page:last-of-type { page-break-after: auto; break-after: auto; }

  .page-number {
    position: absolute;
    top: 0.5in;
    right: 1in;
    font-size: 12pt;
  }

  ${draftStampCSS()}
  ${draftQrCSS()}
  ${printReflowCSS(pageHeight)}

  /* Title page */
  .title-page .page-number { display: none; }
  .title-page .page-content { display: flex; flex-direction: column; position: relative; height: ${exportPageSize === 'a4' ? 'calc(297mm - 50mm)' : 'calc(11in - 2in)'}; overflow: hidden; }
  .title-center { text-align: center; padding-top: ${exportPageSize === 'a4' ? '80mm' : '3in'}; }
  .title-bottom { position: absolute; bottom: 0; left: 0; }
  .tp-project-logo { max-height: 72pt; max-width: 240pt; object-fit: contain; margin-bottom: 24pt; display: block; margin-left: auto; margin-right: auto; }
  .tp-title { font-size: 24pt; font-weight: bold; text-transform: uppercase; margin-bottom: 24pt; }
  .tp-credit { font-size: 12pt; margin-bottom: 12pt; }
  .tp-author { font-size: 12pt; margin-bottom: 12pt; }
  .tp-source { font-size: 12pt; font-style: italic; margin-bottom: 12pt; }
  .tp-info { font-size: 10pt; margin-bottom: 6pt; }
  .tp-company { margin-bottom: 6pt; }
  .tp-company-logo { max-height: 28pt; max-width: 120pt; object-fit: contain; display: block; margin-bottom: 4pt; }
  .tp-company-name { font-size: 10pt; font-weight: bold; }

  /* Element types */
  .el {
    font-family: 'Courier Prime', 'Courier New', Courier, monospace;
    font-size: 12pt;
    line-height: 1;
    white-space: pre-wrap;
    word-wrap: break-word;
  }

  .el-scene-heading {
    font-weight: bold;
    text-transform: uppercase;
    margin-top: 24pt;
    padding-bottom: 12pt;
  }
  .page-content > .el-scene-heading:first-child { margin-top: 0; }

  .el-action { padding-top: 12pt; }

  .el-character {
    text-transform: uppercase;
    margin-left: 2.2in;
    padding-top: 12pt;
  }

  .el-parenthetical {
    margin-left: 1.6in;
    margin-right: 2in;
  }

  .el-dialogue {
    margin-left: 1in;
    margin-right: 1.5in;
  }

  .el-transition {
    text-transform: uppercase;
    text-align: right;
    padding-top: 12pt;
    padding-bottom: 12pt;
  }

  .el-centered {
    text-align: center;
    padding-top: 12pt;
  }

  .el-note {
    font-style: italic;
    color: #666;
    border-left: 2px solid #ccc;
    padding-left: 12pt;
    padding-top: 12pt;
  }

  /* Screen preview */
  @media screen {
    body { background: #e0e0e0; padding: 40px 0; }
    .page {
      background: white;
      box-shadow: 0 2px 12px rgba(0,0,0,0.18);
      margin-bottom: 32px;
    }
  }

  /* Print — keep .page padding so layout matches the screen preview exactly.
     margin: 0 on @page prevents the browser adding its own margins on top. */
  @media print {
    body { background: white; padding: 0; }
    .page { box-shadow: none; margin: 0; background: white; }
  }

  @page {
    size: ${exportPageSize === 'a4' ? 'a4' : 'letter'};
    margin: 0;
  }
</style>
</head>
<body>
${titlePageHTML}
${pageHTML}
<script>${PRINT_REFLOW_SCRIPT}<\/script>
<script>
  // Once fonts load, fix any page that overflowed its sheet, then print
  document.fonts.ready.then(() => {
    window.__reflowPages();
    setTimeout(() => window.print(), 300);
  });
<\/script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  }, []);

  // Import / Export Handlers

  const handleImportFile = useCallback(async (format: 'fdx' | 'fountain') => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = format === 'fdx' ? '.fdx' : '.fountain,.txt';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();

      try {
        let titlePage: TitlePageData = {};
        let importedElements: Partial<ScriptElement>[] = [];

        if (format === 'fdx') {
          const result = parseFDX(text);
          titlePage = result.titlePage;
          importedElements = result.elements;
        } else {
          const result = parseFountain(text);
          titlePage = result.titlePage;
          importedElements = result.elements;
        }

        if (!currentScript) {
          toast.warning('Please select or create a script first.');
          return;
        }

        // Confirm import
        const count = importedElements.length;
        if (!(await askConfirm(`Import ${count} elements from ${file.name}? This will replace the current script content.`))) return;

        const supabase = createClient();

        // Save current as draft first — and don't replace anything if that fails
        if (elements.length > 0) {
          const { error: draftErr } = await supabase.rpc('save_script_draft', {
            p_script_id: currentScript.id,
            p_draft_name: `Pre-import backup`,
            p_notes: `Auto-saved before importing ${file.name}`,
          });
          if (draftErr) throw new Error(`Couldn't save a backup draft, import cancelled (${draftErr.message})`);
        }

        await replaceScriptElements(currentScript.id, importedElements.map((el, i) => ({
          element_type: el.element_type || 'action',
          content: el.content || '',
          sort_order: i,
          scene_number: el.scene_number || null,
          created_by: user?.id,
          last_edited_by: user?.id,
        })));

        // Update title page
        if (titlePage.title || titlePage.author) {
          await supabase.from('scripts').update({ title_page_data: titlePage }).eq('id', currentScript.id);
          // Update the Zustand store so exports pick up the title page immediately
          setCurrentScript({ ...currentScript, title_page_data: titlePage });
        }

        // Refresh
        fetchElements(currentScript.id);
        setShowImportExport(false);
        toast.success(`Successfully imported ${count} elements from ${file.name}!`);
      } catch (err: unknown) {
        toast.error('Import error: ' + (err instanceof Error ? err.message : 'Unknown error'));
      }
    };
    input.click();
  }, [currentScript, elements, user, fetchElements, setCurrentScript]);

  const handleExportFDX = useCallback(() => {
    if (!currentScript || elements.length === 0) return;
    const exportElements = elements.filter((e) => isElementVisible(e, versionConfig.disabled));
    const xml = generateFDX({
      titlePage: currentScript.title_page_data || undefined,
      elements: exportElements,
      scriptTitle: currentScript.title,
    });
    downloadFile(xml, `${currentScript.title || 'script'}.fdx`, 'application/xml');
    setShowImportExport(false);
  }, [currentScript, elements, versionConfig]);

  const handleExportFountain = useCallback(() => {
    if (!currentScript || elements.length === 0) return;
    const exportElements = elements.filter((e) => isElementVisible(e, versionConfig.disabled));
    const text = generateFountain({
      titlePage: currentScript.title_page_data || undefined,
      elements: exportElements,
    });
    downloadFile(text, `${currentScript.title || 'script'}.fountain`, 'text/plain');
    setShowImportExport(false);
  }, [currentScript, elements, versionConfig]);

  const handleExportPlainText = useCallback(() => {
    if (!currentScript || elements.length === 0) return;
    const tp = currentScript.title_page_data;
    const lines: string[] = [];
    // Title page
    if (tp && (tp.title || tp.author)) {
      lines.push('', '');
      if (tp.title) { lines.push(tp.title.toUpperCase()); lines.push(''); }
      if (tp.credit) { lines.push(tp.credit); lines.push(''); }
      if (tp.author) { lines.push(tp.author); lines.push(''); }
      if (tp.source) { lines.push(tp.source); lines.push(''); }
      if (tp.draft_date) lines.push(tp.draft_date);
      if (tp.contact) lines.push(tp.contact);
      if (tp.copyright) lines.push(tp.copyright);
      lines.push('', '---', '');
    }
    const exportElements = elements.filter((e) => isElementVisible(e, versionConfig.disabled));
    for (const el of exportElements) {
      const c = (el.content || '').trim();
      if (!c) { lines.push(''); continue; }
      switch (el.element_type) {
        case 'scene_heading': lines.push('', c.toUpperCase(), ''); break;
        case 'character': lines.push('', '    ' + c.toUpperCase()); break;
        case 'parenthetical': lines.push('    ' + c); break;
        case 'dialogue': lines.push('    ' + c); break;
        case 'transition': lines.push('', c.toUpperCase(), ''); break;
        default: lines.push(c); break;
      }
    }
    downloadFile(lines.join('\n'), `${currentScript.title || 'script'}.txt`, 'text/plain');
    setShowImportExport(false);
  }, [currentScript, elements, versionConfig]);

  const handleExportHTML = useCallback(() => {
    if (!currentScript || elements.length === 0) return;
    const tp = currentScript.title_page_data;
    let html = `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${currentScript.title || 'Script'}</title>
<style>
  body { font-family: 'Courier Prime', 'Courier New', monospace; max-width: 8in; margin: 1in auto; font-size: 12pt; line-height: 1.5; color: #000; }
  .scene-heading { font-weight: bold; text-transform: uppercase; margin-top: 1.5em; }
  .action { margin: 1em 0; }
  .character { text-transform: uppercase; margin-left: 2.5in; margin-top: 1em; margin-bottom: 0; }
  .parenthetical { margin-left: 2in; margin-top: 0; margin-bottom: 0; }
  .dialogue { margin-left: 1.5in; margin-right: 2in; margin-top: 0; }
  .transition { text-align: right; text-transform: uppercase; margin-top: 1em; }
  .note { color: #666; font-style: italic; border-left: 3px solid #ddd; padding-left: 0.5em; }
  .title-page { text-align: center; min-height: 80vh; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
  .title-page h1 { text-transform: uppercase; letter-spacing: 0.1em; }
  .title-page .contact { position: absolute; bottom: 1in; left: 1in; text-align: left; font-size: 10pt; }
  @media print { body { margin: 0; } }
</style></head><body>\n`;
    if (tp && (tp.title || tp.author)) {
      html += '<div class="title-page">';
      if (tp.project_logo_url) html += `<img src="${tp.project_logo_url}" style="max-height:72pt;max-width:240pt;object-fit:contain;display:block;margin:0 auto 18pt" alt="" />`;
      if (tp.title) html += `<h1>${tp.title}</h1>`;
      if (tp.credit) html += `<p>${tp.credit}</p>`;
      if (tp.author) html += `<p>${tp.author}</p>`;
      if (tp.source) html += `<p><em>${tp.source}</em></p>`;
      if (tp.draft_date || tp.contact || tp.copyright || tp.company_name || tp.company_logo_url) {
        html += '<div class="contact">';
        if (tp.company_logo_url) html += `<img src="${tp.company_logo_url}" style="max-height:24pt;max-width:110pt;object-fit:contain;display:block;margin-bottom:4pt" alt="" />`;
        if (tp.company_name) html += `<p><strong>${tp.company_name}</strong></p>`;
        if (tp.draft_date) html += `<p>${tp.draft_date}</p>`;
        if (tp.contact) html += `<p>${tp.contact}</p>`;
        if (tp.copyright) html += `<p>${tp.copyright}</p>`;
        html += '</div>';
      }
      html += '</div>\n';
    }
    const exportHtmlEls = elements.filter((e) => isElementVisible(e, versionConfig.disabled));
    for (const el of exportHtmlEls) {
      const c = (el.content || '').trim();
      if (!c) continue;
      const cls = el.element_type.replace('_', '-');
      html += `<p class="${cls}">${c}</p>\n`;
    }
    html += '</body></html>';
    downloadFile(html, `${currentScript.title || 'script'}.html`, 'text/html');
    setShowImportExport(false);
  }, [currentScript, elements, versionConfig]);

  // ── Electron: Save / Open .screenplay files ─────────────────────
  const handleElectronSave = useCallback(async () => {
    if (!window.electron || !currentScript) return;
    const data = {
      version: 1,
      script: currentScript,
      elements,
      savedAt: new Date().toISOString(),
    };
    const result = await window.electron.saveFile({
      defaultPath: `${currentScript.title || 'script'}.screenplay`,
      filters: [{ name: 'Screenplay Files', extensions: ['screenplay'] }],
    });
    if (!result.canceled && result.filePath) {
      await window.electron.writeFile(result.filePath, JSON.stringify(data, null, 2));
      toast.success('Script saved');
    }
  }, [currentScript, elements]);

  const handleElectronOpen = useCallback(async () => {
    if (!window.electron) return;
    const result = await window.electron.openFile({
      filters: [{ name: 'Screenplay Files', extensions: ['screenplay'] }],
    });
    if (result.canceled || !result.filePaths[0]) return;
    try {
      const content = await window.electron.readFile(result.filePaths[0]);
      const data = JSON.parse(content);
      if (data.elements && Array.isArray(data.elements)) {
        // Replace current elements with loaded ones
        const store = useScriptStore.getState();
        store.setElements(data.elements);
        if (data.script) store.setCurrentScript(data.script);
        toast.success('Script loaded');
      }
    } catch (err) {
      toast.error('Failed to open file');
      logger.error('ScriptEditor', 'Electron open error:', err);
    }
    setShowImportExport(false);
  }, []);

  // ── Silent save: uses cached path, no dialog ──────────────────
  const handleSilentSave = useCallback(async () => {
    if (!window.electron || !currentScript) return;
    const projectId = currentScript.project_id;
    const cachedPath = getCachedSavePath(projectId);

    const data = {
      version: 1,
      script: currentScript,
      elements,
      savedAt: new Date().toISOString(),
    };

    if (cachedPath) {
      // Reuse the last save location — no dialog
      await window.electron.writeFile(cachedPath, JSON.stringify(data, null, 2));
      toast.success('Saved');
    } else {
      // First save — show dialog and cache the path
      const result = await window.electron.saveFile({
        defaultPath: `${currentScript.title || 'script'}.screenplay`,
        filters: [{ name: 'Screenplay Files', extensions: ['screenplay'] }],
      });
      if (!result.canceled && result.filePath) {
        await window.electron.writeFile(result.filePath, JSON.stringify(data, null, 2));
        setCachedSavePath(projectId, result.filePath);
        toast.success('Saved');
      }
    }
  }, [currentScript, elements]);

  useElectronMenu({
    'menu:save': () => { handleSilentSave(); },
    'menu:save-as': () => { handleElectronSave(); },
    // File › Open is handled app-wide: it opens the file as a project.
  });

  // Rename / delete from the scripts sidebar ⋯ menu or the Export menu
  const [scriptToRename, setScriptToRename] = useState<Script | null>(null);
  const [scriptToDelete, setScriptToDelete] = useState<Script | null>(null);
  const handleDeleteScript = useCallback(() => {
    if (currentScript) setScriptToDelete(currentScript);
  }, [currentScript]);

  const confirmDeleteScript = async () => {
    if (!scriptToDelete) return true;
    const deleted = scriptToDelete;
    const res = await deleteScript(deleted.id);
    if (!res.ok) { toast.error(res.message); return false; }
    toast.success(`Deleted “${deleted.title}”`);
    // Deleting the open script: reload the editor so it opens another one
    if (deleted.id === currentScript?.id) window.location.href = `/projects/${deleted.project_id}/script`;
    return true;
  };

  const confirmRenameScript = async (title: string) => {
    if (!scriptToRename) return true;
    const res = await renameScript(scriptToRename.id, title);
    if (!res.ok) { toast.error(res.message); return false; }
    toast.success('Script renamed');
    return true;
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
      e.preventDefault();
      setShowSearch(true);
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'p') {
      e.preventDefault();
      handleExportPDF();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      if (isElectronMode()) {
        handleSilentSave();
      } else {
        // Actually push pending edits and report what happened
        flushSyncQueue().then(() => {
          const st = getSyncStatus();
          if (!navigator.onLine) toast.warning('Offline — changes are saved on this device and will sync when you reconnect');
          else if (st.failed > 0) toast.error(`${st.failed} change${st.failed === 1 ? '' : 's'} couldn't be saved. Use Retry in the status bar.`);
          else toast.success('All changes are saved');
        });
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undoScript();
    }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
      e.preventDefault();
      redoScript();
    }
  };

  return (
    <>
      {/* Creator Format Intro Modal */}
      {showFormatIntro && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-surface-900 border border-surface-700 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-6 border-b border-surface-800 bg-gradient-to-r from-brand-600/20 to-purple-600/20">
              <h2 className="text-2xl font-bold text-white">Welcome to Creator Format</h2>
              <p className="text-surface-300 mt-1">A structured script format designed for YouTubers & content creators</p>
            </div>
            
            <div className="p-6">
              <p className="text-surface-300 mb-4">
                Unlike traditional screenplays, content creator scripts focus on what you&apos;ll <strong className="text-white">say</strong> and what viewers will <strong className="text-white">see</strong>. 
                Our format helps you organize your video structure clearly.
              </p>
              
              <div className="bg-surface-800 rounded-xl p-4 mb-6">
                <h3 className="text-sm font-semibold text-white mb-3">Element Types</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {YOUTUBE_FORMAT_GUIDE.elements.map(el => (
                    <div key={el.type} className="flex items-start gap-3 p-2 rounded-lg hover:bg-surface-700/50">
                      <code className="px-2 py-1 bg-surface-700 text-brand-500 rounded font-mono text-sm">{el.symbol}</code>
                      <div>
                        <p className="text-white font-medium text-sm">{el.name}</p>
                        <p className="text-surface-400 text-xs">{el.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-surface-800/50 rounded-xl p-4 mb-6">
                <h3 className="text-sm font-semibold text-white mb-2">Quick Start</h3>
                <pre className="text-sm text-surface-300 font-mono whitespace-pre-wrap">
{`# Intro (0:00)
! Ever wondered how to get 10x more views?
> In today's video, I'll show you exactly how...
[ Screen recording of analytics ]

# Main Content (0:30)
> First, let's talk about the algorithm...
[ B-roll of typing ]

* Don't forget to subscribe!
$ SPONSOR: Bored VPN - Get 60% off with code...`}
                </pre>
              </div>

              <p className="text-xs text-surface-500 mb-4">
                You can change your preference anytime in Display Settings.
              </p>
            </div>

            <div className="p-4 border-t border-surface-800 flex justify-end gap-3">
              <Button variant="ghost" onClick={() => dismissFormatIntro(false)}>
                Use Plain Text Instead
              </Button>
              <Button onClick={() => dismissFormatIntro(true)}>
                Use Creator Format
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className={cn(
        zenMode ? 'fixed inset-0 z-[200] flex flex-col bg-[#080810]' : 'flex h-[calc(100dvh-3rem)] md:h-[100dvh] overflow-hidden',
      )} onKeyDown={handleEditorKeyDown}>
      {/* Scripts sidebar toggle on mobile/tablet */}
      {!zenMode && (
      <button onClick={() => setShowScriptsSidebar(!showScriptsSidebar)}
        className="fixed bottom-4 left-4 z-30 lg:hidden p-3 bg-brand-600 text-white rounded-full shadow-lg">
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" /></svg>
      </button>
      )}

      {/* Sidebar */}
      {!zenMode && (
      <div className={cn(
        'w-56 border-r border-surface-800 flex flex-col bg-surface-950 overflow-hidden shrink-0',
        'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-64 max-lg:transition-transform max-lg:duration-200',
        showScriptsSidebar ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full'
      )}>
        {/* Mobile/tablet close */}
        <button onClick={() => setShowScriptsSidebar(false)}
          className="lg:hidden absolute top-2 right-2 p-1.5 text-surface-500 hover:text-white z-10">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
        <div className="p-3 border-b border-surface-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-surface-500 uppercase tracking-[0.04em]">Scripts</span>
            <button onClick={() => setShowNewScript(true)} className="p-1 rounded text-surface-500 hover:text-white hover:bg-surface-900/10">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
            </button>
          </div>
          {scripts.map((script) => (
            <div key={script.id} className="relative group mb-0.5">
              <button onClick={() => setCurrentScript(script)}
                className={cn('w-full text-left pl-2 pr-8 py-1.5 rounded text-xs transition-colors',
                  currentScript?.id === script.id ? 'bg-brand-600/10 text-brand-500' : 'text-surface-400 hover:text-white hover:bg-surface-900/5'
                )}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{script.title}</span>
                  <span className="text-[11px] text-surface-500 shrink-0">v{script.version}</span>
                </div>
              </button>
              <MoreMenu
                className="absolute right-0.5 top-1/2 -translate-y-1/2"
                buttonClassName="p-1 bg-transparent hover:bg-surface-800 text-surface-500"
                label={`Actions for ${script.title}`}
                items={[
                  { label: 'Rename', icon: 'rename', onSelect: () => setScriptToRename(script) },
                  { label: 'Delete script', icon: 'delete', danger: true, onSelect: () => setScriptToDelete(script) },
                ]}
              />
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {isContentCreator ? (
            <>
              <p className="text-xs font-medium text-surface-500 uppercase tracking-[0.04em] mb-2">Chapters ({chapterMarkers.length})</p>
              <div className="space-y-0.5">
                {chapterMarkers.map((chapter, _i) => (
                  <button key={chapter.id} onClick={() => {
                    document.getElementById(`el-${chapter.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }} className="w-full text-left px-2 py-1.5 rounded text-xs text-surface-400 hover:text-white hover:bg-surface-900/5 transition-colors">
                    <span className="text-brand-500 mr-1">#</span>
                    <span className="truncate">{(chapter.content || '# Untitled Chapter').replace(/^#\s*/, '')}</span>
                  </button>
                ))}
                {chapterMarkers.length === 0 && (
                  <p className="text-xs text-surface-500 px-2 py-1">No chapters yet. Start a line with # to create one.</p>
                )}
              </div>
            </>
          ) : isAudioDrama && resolvedAudioFormat === 'us_radio' ? (
            <>
              <p className="text-xs font-medium text-surface-500 uppercase tracking-[0.04em] mb-2">Acts ({actBreaks.length})</p>
              <div className="space-y-0.5">
                {actBreaks.map((act, i) => (
                  <button key={act.id} onClick={() => {
                    document.getElementById(`el-${act.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }} className="w-full text-left px-2 py-1.5 rounded text-xs text-surface-400 hover:text-white hover:bg-surface-900/5 transition-colors">
                    <span className="text-amber-400 mr-1">{i + 1}.</span>
                    <span className="truncate">{act.content || 'Act Break'}</span>
                  </button>
                ))}
                {actBreaks.length === 0 && (
                  <p className="text-xs text-surface-500 px-2 py-1">No acts yet. Add an Act Break element.</p>
                )}
              </div>
            </>
          ) : isComic ? (
            <>
              <p className="text-xs font-medium text-surface-500 uppercase tracking-[0.04em] mb-2">Pages & Panels</p>
              <div className="space-y-0.5">
                {elements.filter(e => e.element_type === 'comic_page' || e.element_type === 'comic_panel').map((el) => (
                  <button key={el.id} onClick={() => {
                    document.getElementById(`el-${el.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }} className={cn('w-full text-left px-2 py-1.5 rounded text-xs hover:bg-surface-900/5 transition-colors',
                    el.element_type === 'comic_page' ? 'text-white font-medium' : 'text-surface-400 hover:text-white'
                  )}>
                    <span className="mr-1 font-mono font-bold text-surface-500">
                      {comicNumberMap[el.id]}
                    </span>
                    <span className="truncate">{el.content || (el.element_type === 'comic_page' ? 'Untitled Page' : 'Untitled Panel')}</span>
                  </button>
                ))}
                {elements.filter(e => e.element_type === 'comic_page' || e.element_type === 'comic_panel').length === 0 && (
                  <p className="text-xs text-surface-500 px-2 py-1">No pages yet. Add a Page element to start.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="text-xs font-medium text-surface-500 uppercase tracking-[0.04em] mb-2">Scenes ({sceneHeadings.length})</p>
              <div className="space-y-0.5">
                {sceneHeadings.map((scene, i) => (
                  <button key={scene.id} onClick={() => {
                    document.getElementById(`el-${scene.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }} className="w-full text-left px-2 py-1.5 rounded text-xs text-surface-400 hover:text-white hover:bg-surface-900/5 transition-colors">
                    <span className="text-surface-500 mr-1">{i + 1}.</span>
                    <span className="truncate">{scene.content || 'Untitled Scene'}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="p-3 border-t border-surface-800">
          {scriptUsers.length > 0 && (
            <div className="mb-3 pb-3 border-b border-surface-800">
              <p className="text-[11px] text-surface-500 uppercase tracking-[0.04em] mb-1.5">Editing Now</p>
              <div className="flex flex-wrap gap-1">
                {scriptUsers.map((u) => (
                  <div key={u.user_id} className="flex items-center gap-1 px-1.5 py-0.5 bg-green-500/10 rounded text-[11px] text-green-400">
                    <div className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                    {(u as UserPresence & { full_name?: string; email?: string }).full_name || (u as UserPresence & { full_name?: string; email?: string }).email || 'User'}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 text-center">
            {isComic ? (
              <>
                <div><p className="text-lg font-bold text-white">{elements.filter(e => e.element_type === 'comic_page').length}</p><p className="text-[11px] text-surface-500">Pages</p></div>
                <div><p className="text-lg font-bold text-white">{elements.filter(e => e.element_type === 'comic_panel').length}</p><p className="text-[11px] text-surface-500">Panels</p></div>
                <div><p className="text-lg font-bold text-white">{wordCount.toLocaleString()}</p><p className="text-[11px] text-surface-500">Words</p></div>
              </>
            ) : (
              <>
                <div><p className="text-lg font-bold text-white">{totalPages}</p><p className="text-[11px] text-surface-500">Pages</p></div>
                <div><p className="text-lg font-bold text-white">{elements.length}</p><p className="text-[11px] text-surface-500">Elements</p></div>
                <div><p className="text-lg font-bold text-white">{wordCount.toLocaleString()}</p><p className="text-[11px] text-surface-500">Words</p></div>
              </>
            )}
          </div>
          {/* Estimated screen time */}
          <div className="mt-3 pt-3 border-t border-surface-800">
            {isComic ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-surface-500 uppercase tracking-[0.04em]">Est. Reading Time</span>
                  <span className="text-sm font-semibold text-white">
                    {(() => {
                      const panels = elements.filter(e => e.element_type === 'comic_panel').length;
                      const mins = Math.ceil(panels / 3);
                      return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`;
                    })()}
                  </span>
                </div>
                <div className="mt-1.5 w-full bg-surface-800 rounded-full h-1.5">
                  <div
                    className="h-1.5 rounded-full bg-white/60 transition-[width] duration-500"
                    style={{ width: `${Math.min(100, (elements.filter(e => e.element_type === 'comic_panel').length / 90) * 100)}%` }}
                  />
                </div>
                <p className="text-[11px] text-surface-500 mt-1">~3 panels/min &middot; {elements.filter(e => e.element_type === 'comic_panel').length} panels &middot; {wordCount.toLocaleString()} words</p>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-surface-500 uppercase tracking-[0.04em]">Est. Screen Time</span>
                  <span className="text-sm font-semibold text-white">
                    {totalPages >= 60
                      ? `${Math.floor(totalPages / 60)}h ${totalPages % 60}m`
                      : `${totalPages} min`
                    }
                  </span>
                </div>
                <div className="mt-1.5 w-full bg-surface-800 rounded-full h-1.5">
                  <div
                    className="h-1.5 rounded-full bg-brand-500 transition-[width] duration-500"
                    style={{ width: `${Math.min(100, (totalPages / 120) * 100)}%` }}
                  />
                </div>
                <p className="text-[11px] text-surface-500 mt-1">~1 min/page &middot; {totalPages} pages &middot; {wordCount.toLocaleString()} words</p>
              </>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Editor */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar — Row 1: Element Types */}
        <div className={cn('border-b border-surface-800/60 bg-surface-950 px-2 md:px-4 py-2 flex items-center gap-2 no-print', zenMode && 'hidden')}>
          {canEdit && (
            // Phones use the floating type picker instead; this row wrapped into a tall stack there
            <div className="hidden md:flex items-center gap-0.5 flex-wrap min-w-0">
              {elementCycle.map((type) => (
                <button key={type} onClick={() => handleToolbarAdd(type)}
                  className={cn('px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all duration-300 ease-spring whitespace-nowrap',
                    activeElementType === type
                      ? 'bg-brand-500/20 text-brand-500 ring-1 ring-brand-500/30 shadow-sm'
                      : 'text-surface-400 hover:text-surface-50 hover:bg-surface-800'
                  )} title={`Add ${ELEMENT_LABELS[type]}`}>
                  {ELEMENT_LABELS[type]}
                </button>
              ))}
            </div>
          )}
          {!canEdit && (
            <span className="text-[11px] text-surface-500 px-2.5 py-1 bg-surface-800/80 rounded-md font-medium shrink-0 ring-1 ring-surface-700/50">Read Only</span>
          )}
          {isAudioDrama && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 shrink-0 ml-2">
              <svg className="w-3 h-3 text-violet-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-7a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" /></svg>
              <span className="text-[11px] font-medium text-violet-300">
                {resolvedAudioFormat === 'bbc_radio' ? 'BBC Scene' : resolvedAudioFormat === 'us_radio' ? 'US Radio' : 'STARC'}
              </span>
            </div>
          )}
          {isStagePlay && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 shrink-0 ml-2">
              <span className="text-[11px]">🎭</span>
              <span className="text-[11px] font-medium text-rose-300">Stage Play</span>
            </div>
          )}
          <div className="flex-1" />
          {/* Reflects the server, not just local state: pending / failed / offline */}
          <SaveStatus localSaving={saving} />

          <div className="hidden sm:block w-px h-4 bg-surface-800 mx-2" />
          <div className="hidden sm:flex min-w-0">
            <ScriptStatsPanel elements={elements} mode="bar" pageCount={totalPages} />
          </div>
        </div>

        {/* Toolbar — Row 2: Tools */}
        <div className={cn('border-b border-surface-800 bg-surface-950 px-2 md:px-4 py-1 flex items-center gap-1 no-print', zenMode && 'hidden')}>
          {/* Left: Editing tools */}
          {canEdit && (
            <>
              <button
                onClick={() => undoScript()}
                disabled={_undoStack.length === 0}
                className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-surface-50 hover:bg-surface-800/80 disabled:opacity-25 disabled:cursor-not-allowed transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center"
                title={`Undo (Cmd+Z)${_undoStack.length > 0 ? ` · ${_undoStack.length} step${_undoStack.length > 1 ? 's' : ''}` : ''}`}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
              </button>
              <button
                onClick={() => redoScript()}
                disabled={_redoStack.length === 0}
                className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-surface-50 hover:bg-surface-800/80 disabled:opacity-25 disabled:cursor-not-allowed transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center"
                title={`Redo (Cmd+Shift+Z)${_redoStack.length > 0 ? ` · ${_redoStack.length} step${_redoStack.length > 1 ? 's' : ''}` : ''}`}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 10H11a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6" /></svg>
              </button>
              <div className="w-px h-4 bg-surface-800 mx-1" />
            </>
          )}

          {/* Center: Navigation & Comments */}
          <button onClick={() => usePlaybackStore.getState().startPlayback(params.id, undefined, characterVoices)} className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-brand-400 hover:bg-surface-800/80 transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center" title="Table Read Mode (Play Script)">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
          </button>
          <button onClick={() => setShowSearch(!showSearch)} className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', showSearch ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')} title={`${t('script.search')} (Cmd+F)`}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          </button>
          <button
            onClick={() => setShowCommentPanel(!showCommentPanel)}
            className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring relative min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', showCommentPanel ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')}
            title="Comments"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" /></svg>
            {scriptComments.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-brand-500 text-[11px] font-bold text-white flex items-center justify-center shadow-sm">
                {scriptComments.filter(c => !c.parent_id).length}
              </span>
            )}
          </button>
          <button onClick={() => titlePageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-white hover:bg-surface-800/80 transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center" title="Scroll to Title Page">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9.5a2.5 2.5 0 00-2.5-2.5H14" /></svg>
          </button>

          <div className="w-px h-4 bg-surface-800 mx-1" />

          {/* Right: Export & Tools */}
          <button onClick={handleExportPDF} className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-white hover:bg-surface-800/80 transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center" title={`${t('script.export_pdf')} (Cmd+P)`}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
          </button>
          {/* Import / Export dropdown */}
          <div className="relative">
            <button ref={importExportRef} onClick={() => setShowImportExport(!showImportExport)} className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', showImportExport ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')} title="Import / Export">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
            </button>
            {showImportExport && (
              <>
                <div className="fixed inset-0 z-[9998]" onClick={() => setShowImportExport(false)} />
                <div className="fixed z-[9999] rounded-xl p-2 animate-scale-in"
                  style={{
                    top: importExportRef.current ? importExportRef.current.getBoundingClientRect().bottom + 8 : 60,
                    right: importExportRef.current ? window.innerWidth - importExportRef.current.getBoundingClientRect().right : 16,
                    minWidth: 220,
                    backgroundColor: '#252542',
                    border: '1px solid rgba(255,255,255,0.13)',
                    boxShadow: '0 32px 80px rgba(0,0,0,0.8), 0 4px 20px rgba(0,0,0,0.5)',
                  }}>
                  <p className="px-3 py-1.5 text-[11px] text-surface-500 font-semibold uppercase tracking-[0.04em]">Import</p>
                  <button onClick={() => handleImportFile('fdx')} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-brand-500">.fdx</span> Final Draft
                  </button>
                  <button onClick={() => handleImportFile('fountain')} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-brand-500">.ftn</span> Fountain
                  </button>
                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', margin: '4px 0' }} />
                  <p className="px-3 py-1.5 text-[11px] text-surface-500 font-semibold uppercase tracking-[0.04em]">Export</p>
                  <button onClick={handleExportPDF} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-emerald-400">.pdf</span> PDF (Print)
                  </button>
                  <button onClick={handleExportFDX} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-emerald-400">.fdx</span> Final Draft
                  </button>
                  <button onClick={handleExportFountain} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-emerald-400">.ftn</span> Fountain
                  </button>
                  <button onClick={handleExportPlainText} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-emerald-400">.txt</span> Plain Text
                  </button>
                  <button onClick={handleExportHTML} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <span className="w-8 text-[11px] font-mono text-emerald-400">.html</span> HTML
                  </button>
                  {isElectronMode() && (
                    <>
                      <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', margin: '4px 0' }} />
                      <p className="px-3 py-1.5 text-[11px] text-surface-500 font-semibold uppercase tracking-[0.04em]">Local File</p>
                      <button onClick={handleElectronSave} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                        <span className="w-8 text-[11px] font-mono text-blue-400">.ss</span> Save to File
                      </button>
                      <button onClick={handleElectronOpen} className="w-full text-left px-3 py-2 text-[13px] text-surface-300 hover:text-white flex items-center gap-2.5 transition-colors"
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                        <span className="w-8 text-[11px] font-mono text-blue-400">.ss</span> Open File
                      </button>
                    </>
                  )}
                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', margin: '4px 0' }} />
                  <p className="px-3 py-1.5 text-[11px] text-surface-500 font-semibold uppercase tracking-[0.04em]">Danger Zone</p>
                  <button onClick={handleDeleteScript} className="w-full text-left px-3 py-2 text-[13px] text-red-400 hover:text-red-300 flex items-center gap-2.5 transition-colors"
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(239,68,68,0.1)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}>
                    <svg className="w-4 h-4 ml-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                    Delete Script
                  </button>
                </div>
              </>
            )}
          </div>
          {/* Script Lock Button */}
          {canLock && currentScript && (
            <button
              onClick={handleToggleLock}
              className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center',
                currentScript.locked
                  ? 'text-amber-400 bg-amber-400/10 hover:bg-amber-400/20'
                  : 'text-surface-500 hover:text-white hover:bg-surface-800/80'
              )}
              title={currentScript.locked ? 'Editing is frozen — click to allow edits again' : 'Freeze editing (read-only for everyone)'}
            >
              {currentScript.locked ? (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
              ) : (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
              )}
            </button>
          )}
          {/* Revision Colour Picker (production-locked scripts take the colour of the open revision set) */}
          {currentScript && !productionLocked && (
            <div className="relative">
              <button
                ref={revisionColorPickerRef}
                onClick={() => setShowRevisionColorPicker(!showRevisionColorPicker)}
                className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring flex items-center gap-1 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 justify-center', showRevisionColorPicker ? 'bg-surface-800/80' : 'hover:bg-surface-800/80')}
                title={`Revision colour: ${currentScript.revision_color || 'white'}`}
              >
                <span
                  className="w-3 h-3 rounded-md border border-surface-600 inline-block"
                  style={{ background: REVISION_COLOR_HEX[currentScript.revision_color] || '#ffffff' }}
                />
                <svg className="w-3 h-3 text-surface-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
              </button>
              {showRevisionColorPicker && (
                <>
                  <div className="fixed inset-0 z-[9998]" onClick={() => setShowRevisionColorPicker(false)} />
                  <div className="fixed z-[9999] rounded-xl p-3 animate-scale-in"
                    style={{
                      top: revisionColorPickerRef.current ? revisionColorPickerRef.current.getBoundingClientRect().bottom + 8 : 60,
                      right: revisionColorPickerRef.current ? window.innerWidth - revisionColorPickerRef.current.getBoundingClientRect().right : 16,
                      minWidth: 180,
                      backgroundColor: '#252542',
                      border: '1px solid rgba(255,255,255,0.13)',
                      boxShadow: '0 32px 80px rgba(0,0,0,0.8), 0 4px 20px rgba(0,0,0,0.5)',
                    }}>
                    <p className="text-[11px] text-surface-500 font-semibold uppercase tracking-[0.04em] mb-2.5">Revision Colour</p>
                    <div className="grid grid-cols-5 gap-1.5">
                      {(Object.entries(REVISION_COLOR_HEX) as [import('@/lib/types').RevisionColor, string][]).map(([color, hex]) => (
                        <button
                          key={color}
                          onClick={() => handleSetRevisionColor(color)}
                          className={cn('w-7 h-7 rounded-md border-2 transition-colors',
                            currentScript.revision_color === color ? 'border-brand-500' : 'border-transparent hover:border-white/30'
                          )}
                          style={{ background: hex }}
                          title={color.charAt(0).toUpperCase() + color.slice(1)}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
          <button onClick={handleSaveDraft} disabled={savingDraft} className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-white hover:bg-surface-800/80 disabled:opacity-50 transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center" title={t('script.draft_snapshot')}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>
          </button>
          <button onClick={() => setShowDrafts(!showDrafts)} className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', showDrafts ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')} title="Draft Timeline">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </button>
          {/* Format Guide Button (for content creators) */}
          {isContentCreator && (
            <button onClick={() => setShowFormatIntro(true)}
              className="p-2 md:p-1.5 rounded-xl text-surface-500 hover:text-white hover:bg-surface-800/80 transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center"
              title="Format Guide">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
            </button>
          )}
          {/* Story Versions */}
          <div className="relative">
            <button
              onClick={() => setShowVersionPanel(!showVersionPanel)}
              className={cn('relative p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center',
                showVersionPanel ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80'
              )}
              title="Story Versions"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
              </svg>
              {allVersions.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-3.5 rounded-full bg-brand-500 text-[11px] font-bold text-white flex items-center justify-center px-0.5 shadow-sm">
                  {allVersions.length}
                </span>
              )}
            </button>
          </div>
          {/* Zen Mode */}
          <button onClick={() => toggleZenMode(!zenMode)}
            className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', zenMode ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')}
            title={zenMode ? 'Exit Zen mode (Esc)' : 'Zen mode — script only (⌘⌥Z)'}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4.5 12.5h15M12 4.5v15M7.5 7.5l9 9M16.5 7.5l-9 9" /></svg>
          </button>
          {/* Display Settings */}
          <div className="relative">
            <button ref={displaySettingsRef} onClick={() => setShowDisplaySettings(!showDisplaySettings)}
              className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', showDisplaySettings ? 'text-brand-500 bg-brand-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')}
              title="Display Settings">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" /></svg>
            </button>
            {showDisplaySettings && (
              <>
                <div className="fixed inset-0 z-[9998]" onClick={() => setShowDisplaySettings(false)} />
                <div className="fixed z-[9999] rounded-xl overflow-hidden animate-scale-in"
                  style={{
                    top: displaySettingsRef.current ? displaySettingsRef.current.getBoundingClientRect().bottom + 8 : 60,
                    right: displaySettingsRef.current ? window.innerWidth - displaySettingsRef.current.getBoundingClientRect().right : 16,
                    width: 272,
                    backgroundColor: '#252542',
                    border: '1px solid rgba(255,255,255,0.13)',
                    boxShadow: '0 32px 80px rgba(0,0,0,0.8), 0 4px 20px rgba(0,0,0,0.5)',
                  }}>
                  {/* Header */}
                  <div className="flex items-center justify-between px-4 pt-3.5 pb-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                    <span className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em]">Display</span>
                    <button onClick={() => setShowDisplaySettings(false)} className="p-0.5 rounded text-surface-500 hover:text-surface-300 transition-colors">
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>

                  {/* Script section */}
                  <div className="px-4 pt-2 pb-1">
                    <p className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em] pt-1.5 pb-1">Script</p>
                    {([
                      { label: 'Scene Numbers', key: 'showSceneNumbers' },
                      { label: 'Character Highlights', key: 'showCharacterHighlights' },
                      { label: 'Show Notes', key: 'showNotes' },
                      { label: 'Revision Colors', key: 'showRevisionColors' },
                    ] as { label: string; key: keyof DisplaySettings }[]).map(({ label, key }) => (
                      <div key={key} className="flex items-center justify-between py-[7px]">
                        <span className="text-[13px] text-surface-300">{label}</span>
                        <button type="button" onClick={() => updateDisplaySettings({ [key]: !displaySettings[key] })}
                          className="relative flex-shrink-0 inline-flex h-[18px] w-[32px] rounded-full transition-colors duration-150 focus:outline-none"
                          style={{ backgroundColor: displaySettings[key] ? '#E54E15' : '#2d2d45' }}>
                          <span className={cn('pointer-events-none absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-[left] duration-150', displaySettings[key] ? 'left-[16px]' : 'left-[2px]')} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Typography section */}
                  <div className="px-4 py-2" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                    <p className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em] pt-1.5 pb-2">Typography</p>
                    <div className="mb-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[13px] text-surface-300">Font Size</span>
                        <span className="text-[11px] font-mono text-brand-500 tabular-nums">{displaySettings.fontSize}pt</span>
                      </div>
                      <input type="range" min={10} max={16} step={1} value={displaySettings.fontSize}
                        onChange={(e) => updateDisplaySettings({ fontSize: Number(e.target.value) })}
                        className="w-full h-[3px] rounded-full appearance-none cursor-pointer"
                        style={{ accentColor: '#E54E15', background: `linear-gradient(to right, #E54E15 ${((displaySettings.fontSize - 10) / 6) * 100}%, #2d2d45 ${((displaySettings.fontSize - 10) / 6) * 100}%)` }} />
                    </div>
                    <div>
                      <span className="text-[13px] text-surface-300 block mb-2">Page Width</span>
                      <div className="flex gap-1 p-1 rounded-lg" style={{ backgroundColor: '#171728' }}>
                        {(['narrow', 'standard', 'wide'] as const).map((w) => (
                          <button key={w} onClick={() => updateDisplaySettings({ pageWidth: w })}
                            className={cn('flex-1 py-1 rounded-md text-[11px] font-medium transition-colors capitalize',
                              displaySettings.pageWidth === w ? 'text-white' : 'text-surface-500 hover:text-surface-300'
                            )}
                            style={displaySettings.pageWidth === w ? { backgroundColor: '#E54E15', boxShadow: '0 1px 6px rgba(229,78,21,0.35)' } : undefined}
                          >{w}</button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Minimap section */}
                  <div className="px-4 py-2" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                    <p className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em] pt-1.5 pb-1">Minimap</p>
                    {([
                      { label: 'Show Minimap', key: 'showMinimap' },
                      { label: 'Sequence Labels', key: 'minimapLabels' },
                      { label: 'Element Colours', key: 'minimapColors' },
                    ] as { label: string; key: keyof DisplaySettings }[]).map(({ label, key }) => (
                      <div key={key} className="flex items-center justify-between py-[7px]">
                        <span className="text-[13px] text-surface-300">{label}</span>
                        <button type="button" onClick={() => updateDisplaySettings({ [key]: !displaySettings[key] })}
                          className="relative flex-shrink-0 inline-flex h-[18px] w-[32px] rounded-full transition-colors duration-150 focus:outline-none"
                          style={{ backgroundColor: displaySettings[key] ? '#E54E15' : '#2d2d45' }}>
                          <span className={cn('pointer-events-none absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-[left] duration-150', displaySettings[key] ? 'left-[16px]' : 'left-[2px]')} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Page section */}
                  <div className="px-4 pt-2 pb-4" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                    <p className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em] pt-1.5 pb-1">Page</p>
                    <div className="flex items-center justify-between py-[7px]">
                      <div>
                        <span className="text-[13px] text-surface-300">Page Gap</span>
                        <p className="text-[11px] text-surface-500 mt-0.5">Gap between pages</p>
                      </div>
                      <button type="button" onClick={() => updateDisplaySettings({ pageSplitGap: !displaySettings.pageSplitGap })}
                        className="relative flex-shrink-0 inline-flex h-[18px] w-[32px] rounded-full transition-colors duration-150 focus:outline-none"
                        style={{ backgroundColor: displaySettings.pageSplitGap ? '#E54E15' : '#2d2d45' }}>
                        <span className={cn('pointer-events-none absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-[left] duration-150', displaySettings.pageSplitGap ? 'left-[16px]' : 'left-[2px]')} />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
          {/* Dark Mode Toggle */}
          <button onClick={() => setDarkMode(!darkMode)}
            className={cn('p-2 md:p-1.5 rounded-xl transition-all duration-300 ease-spring min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center', darkMode ? 'text-yellow-400 hover:bg-surface-800/80' : 'text-surface-500 hover:text-white hover:bg-surface-800/80')}
            title={darkMode ? 'Light Mode' : 'Dark Mode'}>
            {darkMode ? (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>
            )}
          </button>

          <div className="w-px h-4 bg-surface-800 mx-1" />
          
          {/* Focus Timer */}
          <div className="relative z-[100] ml-1">
            <FocusTimer 
              workMinutes={25} 
              breakMinutes={5}
              onSessionComplete={() => {
                // Award XP when pomodoro completes
                fetch('/api/gamification/award', {
                  method: 'POST',
                  body: JSON.stringify({ action: 'POMODORO_COMPLETE' }),
                }).catch(() => {});
              }} 
            />
          </div>
        </div>

        {/* Locked script banner */}
        {currentScript?.locked && !zenMode && (
          <div className="flex items-center gap-2 px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 no-print">
            <svg className="w-4 h-4 text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
            <span className="text-xs text-amber-300 flex-1">
              Editing is <strong>frozen</strong> for everyone.
              {canLock && <span className="ml-1 opacity-70">Use the padlock in the toolbar to allow edits again.</span>}
            </span>
          </div>
        )}

        {/* Production lock: writing goes on, every change lands in the open revision set */}
        {productionLocked && !currentScript?.locked && !zenMode && (() => {
          const set = revisionSet(currentScript?.revision_set ?? 1);
          return (
            <div className="flex items-center gap-3 px-4 py-2 border-b border-surface-800 bg-surface-900/60 no-print">
              <span className="w-2.5 h-2.5 shrink-0 border border-surface-600" style={{ background: REVISION_COLOR_HEX[set.color] || '#fff' }} />
              <span className="text-xs text-surface-300 flex-1">
                <span className="font-mono uppercase tracking-[0.06em] text-surface-500 mr-2">Production lock</span>
                Scene numbers and pages are frozen. Changes go into the <strong className="text-white">{set.label}</strong> pages.
              </span>
              <Link href={`/projects/${currentProject?.id ?? ''}/revisions`} className="text-xs font-medium text-brand-400 hover:text-brand-300 shrink-0">Revisions →</Link>
            </div>
          );
        })()}

        {/* Document */}
        <div ref={scrollContainerRef} className={cn(
          'flex-1 overflow-y-auto min-h-0 bg-surface-900/30 transition-colors duration-300',
          zenMode ? 'pb-28 bg-[#080810]' : 'pb-20 lg:pb-0',
        )}>
          {/* Title page — hidden in Zen mode */}
          {currentScript && !zenMode && (
            <div ref={titlePageRef} className={cn('sp-page mx-auto mt-4 md:mt-8 mb-0', scriptPageSize === 'a4' && 'sp-page-a4', darkMode && 'sp-dark')}>
              {/* Use sp-page's own 1in/1.5in padding — no extra padding inside */}
              <div className="flex flex-col" style={{ minHeight: scriptPageSize === 'a4' ? 'calc(297mm - 50mm)' : 'calc(11in - 2in)' }}>

                {/* Hint */}
                <div className="text-right mb-4 pointer-events-none select-none">
                  <span className={cn('text-[11px]', darkMode ? 'text-surface-700' : 'text-gray-300')}>
                    Click any field to edit
                  </span>
                </div>

                {/* TOP: project logo */}
                <div className="flex justify-center mb-8">
                  <TitlePageLogoZone
                    url={currentScript.title_page_data?.project_logo_url}
                    label="Add Project Logo"
                    field="project_logo_url"
                    projectId={params.id}
                    darkMode={darkMode}
                    onSave={saveTitlePageField}
                  />
                </div>

                {/* MIDDLE: title block — centered, flex-1 so it takes remaining space */}
                <div className="flex-1 flex flex-col items-center justify-center gap-0.5">
                  <TitlePageField
                    value={currentScript.title_page_data?.title ?? ''}
                    // Suggest what we already know instead of generic filler
                    placeholder={currentProject?.title?.toUpperCase() || 'TITLE'}
                    className={cn(
                      'text-2xl font-semibold uppercase tracking-wide text-center w-full print:text-black',
                      darkMode ? 'text-white placeholder:text-surface-700' : 'text-black placeholder:text-gray-300',
                    )}
                    onSave={(v) => saveTitlePageField('title', v)}
                  />
                  <TitlePageField
                    value={currentScript.title_page_data?.credit ?? ''}
                    placeholder="Written by"
                    className={cn(
                      'text-sm text-center w-full mt-6 print:text-black',
                      darkMode ? 'text-surface-400 placeholder:text-surface-700' : 'text-gray-600 placeholder:text-gray-300',
                    )}
                    onSave={(v) => saveTitlePageField('credit', v)}
                  />
                  <TitlePageField
                    value={currentScript.title_page_data?.author ?? ''}
                    placeholder={user?.full_name || user?.display_name || 'Author Name'}
                    className={cn(
                      'text-sm text-center w-full print:text-black',
                      darkMode ? 'text-surface-400 placeholder:text-surface-700' : 'text-gray-600 placeholder:text-gray-300',
                    )}
                    onSave={(v) => saveTitlePageField('author', v)}
                  />
                  <TitlePageField
                    value={currentScript.title_page_data?.source ?? ''}
                    placeholder="Based on…"
                    className={cn(
                      'text-xs italic text-center w-full mt-3 print:text-black',
                      darkMode ? 'text-surface-500 placeholder:text-surface-700' : 'text-gray-400 placeholder:text-gray-300',
                    )}
                    onSave={(v) => saveTitlePageField('source', v)}
                  />
                </div>

                {/* BOTTOM: left = company + metadata, right = notes */}
                <div className="flex justify-between items-end gap-4 mt-8">
                  <div className="flex flex-col gap-1 max-w-[240px]">
                    <TitlePageLogoZone
                      url={currentScript.title_page_data?.company_logo_url}
                      label="Production Co. Logo"
                      field="company_logo_url"
                      projectId={params.id}
                      darkMode={darkMode}
                      onSave={saveTitlePageField}
                      small
                    />
                    <TitlePageField
                      value={currentScript.title_page_data?.company_name ?? ''}
                      placeholder="Production Company"
                      className={cn(
                        'text-[11px] font-semibold print:text-black',
                        darkMode ? 'text-surface-400 placeholder:text-surface-700' : 'text-gray-500 placeholder:text-gray-300',
                      )}
                      onSave={(v) => saveTitlePageField('company_name', v)}
                    />
                    <TitlePageField
                      value={currentScript.title_page_data?.draft_date ?? ''}
                      placeholder="Draft Date"
                      className={cn(
                        'text-[11px] print:text-black',
                        darkMode ? 'text-surface-500 placeholder:text-surface-700' : 'text-gray-500 placeholder:text-gray-300',
                      )}
                      onSave={(v) => saveTitlePageField('draft_date', v)}
                    />
                    <TitlePageField
                      value={currentScript.title_page_data?.contact ?? ''}
                      placeholder="Contact Info"
                      className={cn(
                        'text-[11px] print:text-black',
                        darkMode ? 'text-surface-500 placeholder:text-surface-700' : 'text-gray-500 placeholder:text-gray-300',
                      )}
                      onSave={(v) => saveTitlePageField('contact', v)}
                    />
                    <TitlePageField
                      value={currentScript.title_page_data?.copyright ?? ''}
                      placeholder="© Copyright"
                      className={cn(
                        'text-[11px] print:text-black',
                        darkMode ? 'text-surface-500 placeholder:text-surface-700' : 'text-gray-500 placeholder:text-gray-300',
                      )}
                      onSave={(v) => saveTitlePageField('copyright', v)}
                    />
                  </div>
                  <div className="max-w-[160px]">
                    <TitlePageField
                      value={currentScript.title_page_data?.notes ?? ''}
                      placeholder="Notes…"
                      className={cn(
                        'text-[11px] text-right print:text-black',
                        darkMode ? 'text-surface-500 placeholder:text-surface-700' : 'text-gray-400 placeholder:text-gray-300',
                      )}
                      onSave={(v) => saveTitlePageField('notes', v)}
                    />
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* ── Hard screenplay pages — one sp-page div per paginated page ── */}
          {scripts.length === 0 ? (
            /* No scripts at all — guide to create first script */
            <div className={cn(
              'sp-page mx-auto my-4 md:my-8',
              scriptPageSize === 'a4' && 'sp-page-a4',
              darkMode && 'sp-dark',
            )} style={{ fontSize: `${displaySettings.fontSize}pt` }}>
              <div className="flex flex-col items-center justify-center py-32 text-center">
                <svg className="w-12 h-12 mb-4 text-surface-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M12 4v16m8-8H4" />
                </svg>
                <p className="text-sm mb-2">No scripts yet</p>
                <p className="text-xs opacity-60 mb-6">Create your first script in this project</p>
                <button onClick={() => setShowNewScript(true)}
                  className={cn('px-4 py-2 rounded text-sm', darkMode ? 'bg-surface-700 hover:bg-surface-600 text-white' : 'bg-surface-800 hover:bg-gray-200 text-white/60')}>
                  + Create Script
                </button>
              </div>
            </div>
          ) : elements.length === 0 ? (
            /* Empty state — single blank page */
            <div className={cn(
              'sp-page mx-auto my-4 md:my-8',
              scriptPageSize === 'a4' && 'sp-page-a4',
              darkMode && 'sp-dark',
            )} style={{ fontSize: `${displaySettings.fontSize}pt` }}>
              <div className="flex flex-col items-center justify-center py-32 text-center">
                <svg className="w-12 h-12 mb-4 text-surface-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="text-sm mb-2">
                  {isAudioDrama ? 'Start writing your audio drama' : isContentCreator ? 'Start writing your script' : isComic ? 'Start writing your comic' : 'Start writing your screenplay'}
                </p>
                <p className="text-xs opacity-60 mb-6">Press Enter to begin. Enter adds a line, Tab changes its type.</p>
                {/* Focused on arrival so a new writer can just press Enter and start */}
                <button autoFocus={canEdit} disabled={!canEdit} onClick={() => handleToolbarAdd(
                  isAudioDrama && audioElementCycle.length > 0 ? audioElementCycle[0]
                  : isContentCreator ? 'chapter_marker'
                  : isComic ? 'comic_page'
                  : 'scene_heading'
                )}
                  className="px-5 py-2.5 rounded-lg text-sm font-medium bg-brand-600 hover:bg-brand-500 text-white focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50">
                  + Add {isAudioDrama && audioElementCycle.length > 0 ? ELEMENT_LABELS[audioElementCycle[0]] : isContentCreator ? 'Chapter' : isComic ? 'Page' : t('script.scene_heading')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {paginatorResult.pages.map((page, pageIdx: number) => {
                // When a search is active, check if this page has any matching elements
                const pageHasVisible = !searchQuery || page.elements.some(
                  (el) => !collapsedElementIds.has(el.id) && (el.content || '').toLowerCase().includes(searchQuery.toLowerCase()),
                );
                if (!pageHasVisible) return null;

                return (
                  <Fragment key={page.pageNum}>
                    {/* Page number strip between pages */}
                    {pageIdx > 0 && (
                      <div className={cn(
                        'text-center text-[11px] font-screenplay select-none pointer-events-none py-1',
                        darkMode ? 'text-surface-500' : 'text-gray-400',
                      )}>
                        {page.label}.
                      </div>
                    )}
                    <div
                      className={cn(
                        'sp-page mx-auto my-2 md:my-3',
                        scriptPageSize === 'a4' && 'sp-page-a4',
                        pageIdx === 0 && 'mt-4 md:mt-8',
                        darkMode && 'sp-dark',
                      )}
                      style={{ fontSize: `${displaySettings.fontSize}pt` }}
                    >
                    {page.elements.map((element) => {
                      // Skip elements hidden inside collapsed sequences
                      if (collapsedElementIds.has(element.id)) return null;
                      // Skip elements that don't match the search query
                      if (searchQuery && !(element.content || '').toLowerCase().includes(searchQuery.toLowerCase())) return null;

                      const isVersionHidden = versionConfig.disabled.length > 0
                        && !isElementVisible(element, versionConfig.disabled);
                      const isFaded = isVersionHidden && versionConfig.showFaded;
                      const isSelected = selectedElementIds.has(element.id);
                      const seqColor = sequenceColorMap[element.id];
                      const isCollapsedSeq = element.element_type === 'sequence' && collapsedSequences.has(element.id);

                      // Hidden (and not showing faded) → subtle ··· indicator
                      if (isVersionHidden && !versionConfig.showFaded) {
                        const versionNames = getElementVersions(element).join(', ');
                        return (
                          <div key={element.id} className="relative flex items-center h-3 my-0.5 group/hidden" title={`Hidden version content${versionNames ? ': ' + versionNames : ''}`}>
                            <span className="absolute -left-5 text-[11px] text-surface-700 select-none font-mono leading-none group-hover/hidden:text-surface-500 transition-colors">···</span>
                          </div>
                        );
                      }

                      const mainEl = (
                        <div
                          key={element.id}
                          className={cn(
                            'relative overflow-visible',
                            isFaded ? 'opacity-20 pointer-events-none select-none' : undefined,
                            isSelected ? 'outline outline-2 outline-brand-500/40 outline-offset-1 rounded-md' : undefined,
                          )}
                          style={element.element_type === 'sequence_end' && seqColor ? { color: seqColor } : undefined}
                          onClick={(e) => {
                            if ((e.metaKey || e.ctrlKey) && canEdit && !isFaded) {
                              e.preventDefault();
                              setSelectedElementIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(element.id)) next.delete(element.id);
                                else next.add(element.id);
                                return next;
                              });
                            }
                          }}
                        >
                          <LineEditor
                            elementId={element.id}
                            darkMode={darkMode}
                            characterNames={characterNames}
                            isHighlighted={searchQuery !== '' && (element.content || '').replace(/<[^>]*>/g, '').toLowerCase().includes(searchQuery.toLowerCase())}
                            showPageBreak={false}
                            pageNumber={elementPageLabels?.[element.id] ?? elementPages[element.id]}
                            onFocused={(type) => setActiveElementType(type)}
                            collaborators={collabMap[element.id] || NO_COLLABORATORS}
                            projectId={params.id}
                            canEdit={canEdit}
                            displaySettings={displaySettings}
                            characterColorMap={characterColorMap}
                            characterVoices={characterVoices}
                            sceneNumberMap={sceneNumberMap}
                            comicNumberMap={comicNumberMap}
                            commentCount={commentCountMap[element.id] || 0}
                            onComment={openCommentPanel}
                            onSequenceSettings={setSequenceColorModalId}
                            isCollapsed={isCollapsedSeq}
                            onCollapseToggle={element.element_type === 'sequence' ? () => toggleCollapseSequence(element.id) : undefined}
                            isContentCreator={isContentCreator}
                            isAudioDrama={isAudioDrama}
                            isStagePlay={isStagePlay}
                            isComic={isComic}
                            audioFormat={resolvedAudioFormat}
                            audioElementCycle={audioElementCycle}
                            stagePlayElementCycle={STAGEPLAY_ELEMENT_CYCLE}
                            comicElementCycle={COMIC_ELEMENT_CYCLE}
                          />
                        </div>
                      );

                      if (isCollapsedSeq) {
                        const count = collapsedCounts[element.id] || 0;
                        return (
                          <Fragment key={element.id}>
                            {mainEl}
                            <div
                              className="relative overflow-visible px-3 py-1.5 text-[11px] select-none cursor-pointer transition-colors text-surface-500 hover:text-surface-300"
                              style={seqColor ? { borderLeft: `3px solid ${seqColor}55` } : undefined}
                              onClick={() => toggleCollapseSequence(element.id)}
                            >
                              ↕ {count} element{count !== 1 ? 's' : ''} hidden — click to expand
                            </div>
                          </Fragment>
                        );
                      }

                      return mainEl;
                    })}

                    {/* Page number footer at bottom-right of each page (except title page) */}
                    {pageIdx > 0 && (
                      <div className={cn(
                        'text-right text-[10pt] font-screenplay select-none pointer-events-none pt-4',
                        darkMode ? 'text-surface-500' : 'text-gray-400',
                      )}>
                        {page.label}.
                      </div>
                    )}
                    </div>
                  </Fragment>
                );
              })}

              {/* Add Element button — sits after the last page */}
              {canEdit && (
                <div className="flex justify-center my-4">
                  <button onClick={() => {
                    const lastType = elements[elements.length - 1]?.element_type || 'action';
                    handleToolbarAdd(isAudioDrama ? getAudioNextElementType(lastType, resolvedAudioFormat) : getNextElementType(lastType));
                  }} className={cn('inline-flex items-center gap-1 px-3 py-1.5 rounded text-xs transition-colors',
                    darkMode ? 'text-surface-400 hover:text-white hover:bg-surface-700' : 'text-gray-400 hover:text-white/60 hover:bg-surface-800'
                  )}>
                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                    {t('script.add_element')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Script Minimap */}
        {displaySettings.showMinimap && !zenMode && (
          <ScriptMinimap
            elements={elements}
            scrollEl={scrollContainerRef}
            showLabels={displaySettings.minimapLabels}
            showColors={displaySettings.minimapColors}
            darkMode={darkMode}
          />
        )}
      </div>

      {/* ── Version Panel (right sidebar) ────────────────────── */}
      {showVersionPanel && !zenMode && (
        <div className="w-72 shrink-0 max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:shadow-2xl">
          <VersionPanel
            versions={allVersions}
            config={versionConfig}
            onChange={handleVersionConfigChange}
            onClose={() => setShowVersionPanel(false)}
            selectedCount={selectedElementIds.size}
            selectedVersions={selectedVersions}
            onTagSelected={canEdit ? handleTagSelectedElements : undefined}
            onUntagSelected={canEdit ? handleUntagSelectedElements : undefined}
            onCreateVersion={canEdit ? handleCreateVersion : undefined}
            onDeleteVersion={canEdit ? handleDeleteVersion : undefined}
            mode="script"
          />
        </div>
      )}

      {/* ── Selection action bar ───────────────────────────────── */}
      {selectedElementIds.size > 0 && !zenMode && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 bg-surface-900 border border-surface-700 rounded-xl shadow-2xl text-sm select-none">
          <span className="text-white font-medium">{selectedElementIds.size} element{selectedElementIds.size !== 1 ? 's' : ''} selected</span>
          <span className="text-surface-700">·</span>
          <button
            onClick={() => setSelectedElementIds(new Set())}
            className="text-surface-400 hover:text-white transition-colors"
          >
            Clear
          </button>
          {canEdit && (
            <>
              <span className="text-surface-700">·</span>
              <button
                onClick={() => {
                  if (selectedElementIds.size > 3 && !confirm(`Delete ${selectedElementIds.size} elements? This cannot be undone.`)) return;
                  Array.from(selectedElementIds).forEach(id => useScriptStore.getState().deleteElement(id));
                  setSelectedElementIds(new Set());
                }}
                className="text-red-400 hover:text-red-300 transition-colors"
              >
                Delete selected
              </button>
            </>
          )}
        </div>
      )}

      {/* ── Mobile Writing Toolbar (above keyboard) ───────────── */}
      {canEdit && keyboardOpen && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface-950 border-t border-surface-800/80 safe-area-pb">
          {/* Element type picker */}
          <div className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto scrollbar-none">
            {elementCycle.map((type) => (
              <button key={type} onClick={() => {
                haptic();
                if (activeElementType === type) {
                  // Same type tapped: change current element's type
                  const focused = document.activeElement;
                  if (focused && focused.id?.startsWith('el-')) {
                    const elId = focused.id.replace('el-', '');
                    useScriptStore.getState().updateElement(elId, { element_type: type });
                  }
                } else {
                  handleToolbarAdd(type);
                }
              }}
                className={cn('shrink-0 px-3 py-2 rounded-xl text-xs font-medium transition-colors min-h-[44px]',
                  activeElementType === type
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-surface-400 bg-surface-800/60 active:bg-surface-700'
                )}>
                {ELEMENT_LABELS[type]}
              </button>
            ))}
          </div>
          {/* Quick format shortcuts for scene headings */}
          {activeElementType === 'scene_heading' && (
            <div className="flex items-center gap-1 px-2 pb-1.5 overflow-x-auto scrollbar-none">
              {['INT.', 'EXT.', 'INT./EXT.', 'FADE IN:', 'CUT TO:', 'FADE OUT.', 'SMASH CUT', 'MATCH CUT'].map((shortcut) => (
                <button key={shortcut} onClick={() => {
                  haptic();
                  const focused = document.activeElement;
                  if (focused && focused.id?.startsWith('el-')) {
                    const elId = focused.id.replace('el-', '');
                    const store = useScriptStore.getState();
                    const el = store.elements.find(e => e.id === elId);
                    if (el) {
                      const newContent = el.content ? el.content + ' ' + shortcut : shortcut;
                      store.updateElement(elId, { content: newContent });
                      // Focus and place cursor at end
                      requestAnimationFrame(() => {
                        const div = document.getElementById(`el-${elId}`);
                        if (div) {
                          div.innerHTML = sanitizeContentHtml(newContent);
                          div.focus();
                          const sel = window.getSelection();
                          const range = document.createRange();
                          range.selectNodeContents(div);
                          range.collapse(false);
                          sel?.removeAllRanges();
                          sel?.addRange(range);
                        }
                      });
                    }
                  }
                }} className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-surface-400 bg-surface-800/40 active:bg-surface-700 transition-colors min-h-[36px]">
                  {shortcut}
                </button>
              ))}
            </div>
          )}
          {/* Quick format shortcuts for transitions */}
          {activeElementType === 'transition' && (
            <div className="flex items-center gap-1 px-2 pb-1.5 overflow-x-auto scrollbar-none">
              {['CUT TO:', 'FADE TO:', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:'].map((shortcut) => (
                <button key={shortcut} onClick={() => {
                  haptic();
                  const focused = document.activeElement;
                  if (focused && focused.id?.startsWith('el-')) {
                    const elId = focused.id.replace('el-', '');
                    const store = useScriptStore.getState();
                    const el = store.elements.find(e => e.id === elId);
                    if (el) {
                      const newContent = shortcut;
                      store.updateElement(elId, { content: newContent });
                      requestAnimationFrame(() => {
                        const div = document.getElementById(`el-${elId}`);
                        if (div) {
                          div.innerHTML = sanitizeContentHtml(newContent);
                          div.focus();
                          const sel = window.getSelection();
                          const range = document.createRange();
                          range.selectNodeContents(div);
                          range.collapse(false);
                          sel?.removeAllRanges();
                          sel?.addRange(range);
                        }
                      });
                    }
                  }
                }} className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-surface-400 bg-surface-800/40 active:bg-surface-700 transition-colors min-h-[36px]">
                  {shortcut}
                </button>
              ))}
            </div>
          )}
          {/* Status bar */}
          <div className="flex items-center justify-between px-3 py-1 border-t border-surface-800/50 text-[11px] text-surface-500">
            <span>{isComic
              ? `${elements.filter(e => e.element_type === 'comic_page').length} pages · ${elements.filter(e => e.element_type === 'comic_panel').length} panels · ${wordCount.toLocaleString()} words`
              : `${totalPages} pgs · ${elements.filter(e => e.element_type === 'scene_heading').length} scenes · ${wordCount.toLocaleString()} words`
            }</span>
            <SaveStatus localSaving={saving} compact />
          </div>
        </div>
      )}

      {/* ── Mobile Scene Jump Bottom Sheet ────────────────────── */}
      {showSceneJump && (
        <div className="lg:hidden fixed inset-0 z-50" onClick={() => setShowSceneJump(false)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="absolute bottom-0 left-0 right-0 bg-surface-900 rounded-t-2xl max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-surface-800">
              <h3 className="text-sm font-bold text-white">{isComic ? 'Jump to Page/Panel' : 'Jump to Scene'}</h3>
              <button onClick={() => setShowSceneJump(false)} className="p-1 text-surface-500 hover:text-white">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {isComic ? (
                elements.filter(e => e.element_type === 'comic_page' || e.element_type === 'comic_panel').map((el) => (
                  <button key={el.id} onClick={() => {
                    document.getElementById(`el-${el.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setShowSceneJump(false);
                  }} className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-surface-300 hover:bg-surface-800 active:bg-surface-700 transition-colors flex items-center gap-2 min-h-[44px]">
                    <span className="font-mono text-xs font-bold text-surface-500">
                      {comicNumberMap[el.id]}
                    </span>
                    <span className="truncate" dangerouslySetInnerHTML={{ __html: sanitizeContentHtml(el.content || '') || (el.element_type === 'comic_page' ? 'Untitled Page' : 'Untitled Panel') }} />
                  </button>
                ))
              ) : (
                elements.filter(e => e.element_type === 'scene_heading').map((el, i) => (
                  <button key={el.id} onClick={() => {
                    document.getElementById(`el-${el.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setShowSceneJump(false);
                  }} className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-surface-300 hover:bg-surface-800 active:bg-surface-700 transition-colors flex items-center gap-2 min-h-[44px]">
                    <span className="text-brand-500 font-mono text-xs font-bold">{sceneNumberMap[el.id] ?? i + 1}</span>
                    <span className="truncate" dangerouslySetInnerHTML={{ __html: sanitizeContentHtml(el.content || '') || 'Untitled Scene' }} />
                  </button>
                ))
              )}
              {((isComic && elements.filter(e => e.element_type === 'comic_page' || e.element_type === 'comic_panel').length === 0) ||
                (!isComic && elements.filter(e => e.element_type === 'scene_heading').length === 0)) && (
                <p className="text-sm text-surface-500 text-center py-8">{isComic ? 'No pages or panels yet' : 'No scenes yet'}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Mobile Scene Jump FAB ─────────────────────────────── */}
      {(isComic
        ? elements.some(e => e.element_type === 'comic_page' || e.element_type === 'comic_panel')
        : elements.some(e => e.element_type === 'scene_heading')
      ) && (
        <button onClick={() => setShowSceneJump(true)}
          className="lg:hidden fixed bottom-[100px] right-4 z-30 p-3 bg-surface-800/90 backdrop-blur text-white rounded-full shadow-lg border border-surface-700/50 min-h-[44px] min-w-[44px] flex items-center justify-center">
          <svg className="w-5 h-5 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9.5a2.2 2.5 0 00-2.5-2.5H14" /></svg>
        </button>
      )}

      {/* ── Zen mode: element types + exit ───────────────────── */}
      {zenMode && (
        <>
          <button
            type="button"
            onClick={() => toggleZenMode(false)}
            className="fixed top-4 right-4 z-[210] flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] uppercase tracking-[0.04em] text-white/50 hover:text-white border border-white/10 hover:border-white/25 bg-black/40 backdrop-blur-md transition-colors"
            title="Exit Zen mode (Esc)"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            Exit Zen
          </button>
          {canEdit && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[210] max-w-[95vw]">
              <div className="flex items-center gap-1 px-2 py-2 rounded-2xl bg-surface-950/95 border border-white/10 shadow-2xl backdrop-blur-md overflow-x-auto scrollbar-none">
                <span className="text-[11px] uppercase tracking-[0.2em] text-white/55 px-2 shrink-0">Type</span>
                {elementCycle.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => applyZenElementType(type)}
                    className={cn(
                      'shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-colors whitespace-nowrap',
                      activeElementType === type
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-surface-400 hover:text-white hover:bg-white/5',
                    )}
                    title={`Set element to ${ELEMENT_LABELS[type]} (Tab also cycles)`}
                  >
                    {ELEMENT_LABELS[type]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Zen mode enter — floating corner button */}
      {!zenMode && canEdit && (
        <button
          type="button"
          onClick={() => toggleZenMode(true)}
          className="fixed bottom-5 right-5 z-30 flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] uppercase tracking-[0.04em] text-white/50 hover:text-white/80 border border-white/10 hover:border-white/20 bg-surface-950/80 backdrop-blur-md shadow-lg transition-colors no-print"
          title="Zen mode — script only (⌘⌥Z)"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4.5 12.5h15M12 4.5v15M7.5 7.5l9 9M16.5 7.5l-9 9" /></svg>
          Zen
        </button>
      )}

      {/* ── Mobile Scroll-to-Top FAB ─────────────────────────── */}
      {!zenMode && (
      <button onClick={() => scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        className="lg:hidden fixed bottom-[100px] left-4 z-30 p-3 bg-surface-800/90 backdrop-blur text-white rounded-full shadow-lg border border-surface-700/50 min-h-[44px] min-w-[44px] flex items-center justify-center">
        <svg className="w-5 h-5 text-surface-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" /></svg>
      </button>
      )}

      {/* ── Comment Panel (right sidebar) ────────────────────── */}
      {showCommentPanel && !zenMode && (
        <ScriptCommentPanel
          elementId={commentPanelElement}
          elements={elements}
          comments={scriptComments}
          userId={user?.id || ''}
          darkMode={darkMode}
          onClose={() => { setShowCommentPanel(false); setCommentPanelElement(null); }}
          onPost={handlePostScriptComment}
          onReply={handleReplyScriptComment}
          onResolve={handleResolveComment}
          onDelete={handleDeleteComment}
          onSelectElement={(id) => {
            setCommentPanelElement(id);
            document.getElementById(`el-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          newCommentText={newCommentText}
          setNewCommentText={setNewCommentText}
          newCommentType={newCommentType}
          setNewCommentType={setNewCommentType}
          posting={postingComment}
        />
      )}

      {/* Modals */}
      <TitlePageModal isOpen={showTitlePage} onClose={() => setShowTitlePage(false)} script={currentScript} />
      <RenameDialog
        isOpen={!!scriptToRename}
        onClose={() => setScriptToRename(null)}
        title="Rename script"
        label="Script name"
        initialValue={scriptToRename?.title || ''}
        onSave={confirmRenameScript}
      />
      <DeleteScriptDialog
        isOpen={!!scriptToDelete}
        onClose={() => setScriptToDelete(null)}
        scriptTitle={scriptToDelete?.title || ''}
        onConfirm={confirmDeleteScript}
      />
      <NewScriptModal isOpen={showNewScript} onClose={() => setShowNewScript(false)}
        projectId={params.id} userId={user?.id || ''}
        onCreated={() => { fetchScripts(params.id, { force: true }); setShowNewScript(false); }}
      />

      {/* Floating format toolbar — shown when text is selected in a script element */}
      {formatToolbar && !zenMode && (
        <div
          className="fixed z-[9990] flex items-center gap-0.5 rounded-lg px-1.5 py-1 no-print"
          style={{ left: formatToolbar.x, top: formatToolbar.y - 4, transform: 'translateX(-50%) translateY(-100%)', backgroundColor: '#252542', border: '1px solid rgba(255,255,255,0.13)', boxShadow: '0 16px 48px rgba(0,0,0,0.7), 0 2px 12px rgba(0,0,0,0.5)' }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            onClick={() => { applyTextFormatting('bold'); }}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-600 transition-colors font-bold text-white text-sm"
            title="Bold (⌘B)"
          ><b>B</b></button>
          <button
            onClick={() => { applyTextFormatting('italic'); }}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-600 transition-colors italic text-white text-sm"
            title="Italic (⌘I)"
          ><i>I</i></button>
          <button
            onClick={() => { applyTextFormatting('underline'); }}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-600 transition-colors underline text-white text-sm"
            title="Underline (⌘U)"
          >U</button>
          <div className="w-px h-4 bg-surface-600 mx-0.5" />
          <button
            onClick={() => { applyTextFormatting('strikethrough'); }}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-600 transition-colors line-through text-surface-300 text-sm"
            title="Strikethrough"
          >S</button>
          <div className="w-px h-4 bg-surface-600 mx-0.5" />
          <button
            onClick={() => { applyTextFormatting('removeFormat'); }}
            className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-600 transition-colors text-surface-400 hover:text-white text-xs"
            title="Clear formatting"
          >✕</button>
        </div>
      )}

      {/* Sequence colour picker */}
      {sequenceColorModalId && (() => {
        const el = document.getElementById('el-' + sequenceColorModalId);
        const rect = el?.getBoundingClientRect();
        const seqEl = elements.find((e) => e.id === sequenceColorModalId);
        return (
          <>
            <div className="fixed inset-0 z-[9998]" onClick={() => setSequenceColorModalId(null)} />
            <div className="fixed z-[9999] rounded-xl p-4"
              style={{
                top: rect ? Math.min(rect.bottom + 8, window.innerHeight - 120) : '50%',
                left: rect ? Math.max(8, rect.left) : '50%',
                backgroundColor: '#252542',
                border: '1px solid rgba(255,255,255,0.13)',
                boxShadow: '0 32px 80px rgba(0,0,0,0.8), 0 4px 20px rgba(0,0,0,0.5)',
              }}>
              <p className="text-[11px] font-semibold text-surface-400 uppercase tracking-[0.04em] mb-3">{seqEl?.element_type === 'scene_heading' ? 'Scene Colour' : seqEl?.element_type === 'act' ? 'Act Colour' : 'Sequence Colour'}</p>
              <div className="grid grid-cols-4 gap-2">
                {SEQUENCE_COLORS.map((color) => (
                  <button key={color}
                    onClick={() => {
                      useScriptStore.getState().updateElement(sequenceColorModalId, { metadata: { ...(seqEl?.metadata || {}), color } });
                      setSequenceColorModalId(null);
                    }}
                    className={cn('w-8 h-8 rounded-lg border-2 transition-colors',
                      (seqEl?.metadata?.color as string) === color ? 'border-white scale-110' : 'border-transparent hover:border-surface-400')}
                    style={{ background: color }}
                    title={color}
                  />
                ))}
              </div>
              {(seqEl?.metadata?.color as string) && (
                <button
                  onClick={() => {
                    const { color: _c, ...restMeta } = (seqEl?.metadata || {}) as Record<string, unknown>;
                    useScriptStore.getState().updateElement(sequenceColorModalId, { metadata: restMeta });
                    setSequenceColorModalId(null);
                  }}
                  className="mt-2 w-full text-[11px] text-surface-400 hover:text-surface-200 transition-colors text-center"
                >
                  Remove colour
                </button>
              )}
            </div>
          </>
        );
      })()}

      {/* Save Draft Modal */}
      <Modal isOpen={showSaveDraftModal} onClose={() => setShowSaveDraftModal(false)} title={t('script.draft_snapshot')} size="sm">
        <div className="space-y-4">
          <Input
            label="Draft Name"
            value={draftNameInput}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraftNameInput(e.target.value)}
            placeholder={`Draft ${drafts.length + 1}`}
            autoFocus
          />
          <Textarea
            label="Notes (optional)"
            value={draftNotesInput}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setDraftNotesInput(e.target.value)}
            placeholder="What changed in this draft?"
            rows={3}
          />
          <div className="flex justify-end gap-3 pt-1">
            <Button variant="ghost" onClick={() => setShowSaveDraftModal(false)}>Cancel</Button>
            <Button onClick={confirmSaveDraft} loading={savingDraft}>Save Snapshot</Button>
          </div>
        </div>
      </Modal>

      {/* Format Guide Reminder Card (floating, for content creators) */}
      {isContentCreator && !showFormatIntro && showFormatReminder && (
        <div className="fixed bottom-6 right-6 z-40 no-print">
          <div className="bg-surface-800 border border-surface-700 rounded-xl shadow-xl p-4 max-w-xs animate-fade-in-up">
            <button
              onClick={() => {
                setShowFormatReminder(false);
                try { localStorage.setItem('ss_hide_format_reminder', 'true'); } catch {}
              }}
              className="absolute top-2 right-2 p-1 text-surface-500 hover:text-white rounded"
              title="Dismiss"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-brand-500/20 flex items-center justify-center flex-shrink-0">
                <svg className="w-4 h-4 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              </div>
              <div className="flex-1 min-w-0 pr-4">
                <p className="text-sm font-medium text-white">Creator Format</p>
                <p className="text-xs text-surface-400 mt-0.5">
                  Use <code className="px-1 py-0.5 bg-surface-700 rounded text-brand-500">#</code> for chapters,
                  <code className="px-1 py-0.5 bg-surface-700 rounded text-brand-500 ml-1">!</code> for hooks,
                  <code className="px-1 py-0.5 bg-surface-700 rounded text-brand-500 ml-1">&gt;</code> for script
                </p>
                <button
                  onClick={() => setShowFormatIntro(true)}
                  className="text-xs text-brand-500 hover:text-brand-400 mt-2 inline-flex items-center gap-1"
                >
                  View full guide
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
      <PlaybackController characterVoices={characterVoices} />
    </>
  );
}

// SCRIPT COMMENT PANEL — right sidebar for inline comments

interface ScriptCommentPanelProps {
  elementId: string | null;
  elements: ScriptElement[];
  comments: (Comment & { profile?: Profile })[];
  userId: string;
  darkMode: boolean;
  onClose: () => void;
  onPost: (elementId: string) => Promise<void>;
  onReply: (parentId: string, content: string, type: CommentType) => Promise<void>;
  onResolve: (id: string) => void;
  onDelete: (id: string) => void;
  onSelectElement: (id: string) => void;
  newCommentText: string;
  setNewCommentText: (v: string) => void;
  newCommentType: CommentType;
  setNewCommentType: (v: CommentType) => void;
  posting: boolean;
}

function ScriptCommentPanel({
  elementId, elements, comments, userId, darkMode,
  onClose, onPost, onReply, onResolve, onDelete, onSelectElement,
  newCommentText, setNewCommentText, newCommentType, setNewCommentType, posting,
}: ScriptCommentPanelProps) {
  // Get unique elements that have comments
  const commentedElementIds = useMemo(() => {
    const ids = new Set<string>();
    comments.forEach(c => { if (!c.parent_id) ids.add(c.entity_id); });
    return Array.from(ids);
  }, [comments]);

  const selectedElement = elements.find(e => e.id === elementId);
  const elementComments = elementId
    ? comments.filter(c => c.entity_id === elementId)
    : [];
  const rootComments = elementComments.filter(c => !c.parent_id);

  // Mini thread component
  function MiniThread({ comment, depth }: { comment: Comment & { profile?: Profile }; depth: number }) {
    const [showReply, setShowReply] = useState(false);
    const [replyText, setReplyText] = useState('');
    const [replyType, setReplyType] = useState<CommentType>('note');
    const [submitting, setSubmitting] = useState(false);
    const replies = elementComments.filter(c => c.parent_id === comment.id);

    const handleReply = async () => {
      if (!replyText.trim()) return;
      setSubmitting(true);
      await onReply(comment.id, replyText.trim(), replyType);
      setReplyText('');
      setShowReply(false);
      setSubmitting(false);
    };

    return (
      <div className={cn(depth > 0 && 'ml-4 border-l border-surface-800 pl-3')}>
        <div className="py-2">
          <div className="flex items-center gap-2 mb-1">
            <Avatar src={comment.profile?.avatar_url} name={comment.profile?.full_name || 'User'} size="sm" />
            <span className="text-xs font-medium text-surface-300">{comment.profile?.full_name || 'Anonymous'}</span>
            {comment.comment_type === 'issue' && !comment.is_resolved && (
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 font-medium">Issue</span>
            )}
            {comment.comment_type === 'suggestion' && (
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-blue-500/20 text-blue-400 font-medium">Suggestion</span>
            )}
            {comment.is_resolved && (
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-green-500/20 text-green-400 font-medium">Resolved</span>
            )}
            <span className="text-[11px] text-surface-500 ml-auto">{timeAgo(comment.created_at)}</span>
          </div>
          <p className="text-sm text-surface-300 whitespace-pre-wrap">{comment.content}</p>
          <div className="flex items-center gap-3 mt-1">
            <button onClick={() => setShowReply(!showReply)} className="text-[11px] text-surface-500 hover:text-brand-500">Reply</button>
            {comment.comment_type === 'issue' && !comment.is_resolved && (
              <button onClick={() => onResolve(comment.id)} className="text-[11px] text-surface-500 hover:text-green-400">Resolve</button>
            )}
            {comment.created_by === userId && (
              <button onClick={() => onDelete(comment.id)} className="text-[11px] text-surface-500 hover:text-red-400">Delete</button>
            )}
          </div>
          {showReply && (
            <div className="mt-2 space-y-2">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply..."
                rows={2}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-white placeholder:text-surface-500 focus:border-brand-500 focus:outline-none resize-none"
              />
              <div className="flex items-center gap-2">
                <select value={replyType} onChange={(e) => setReplyType(e.target.value as CommentType)}
                  className="rounded-lg border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-white" aria-label="Comment type">
                  <option value="note">Note</option>
                  <option value="suggestion">Suggestion</option>
                  <option value="issue">Issue</option>
                </select>
                <Button size="sm" onClick={handleReply} loading={submitting}>Reply</Button>
              </div>
            </div>
          )}
        </div>
        {replies.map(r => <MiniThread key={r.id} comment={r} depth={depth + 1} />)}
      </div>
    );
  }

  return (
    <aside className="w-80 lg:w-96 border-l border-surface-800 flex flex-col bg-surface-950 shrink-0 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-surface-800 px-4 py-3">
        <h3 className="text-sm font-semibold text-white">Script Comments</h3>
        <button aria-label="Close" onClick={onClose} className="p-1 rounded text-surface-400 hover:text-white hover:bg-surface-900/5">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      {/* Element selector — list of elements with comments */}
      {commentedElementIds.length > 0 && !elementId && (
        <div className="border-b border-surface-800 px-3 py-2 overflow-y-auto max-h-60">
          <p className="text-[11px] text-surface-500 uppercase tracking-[0.04em] mb-2">Elements with comments</p>
          {commentedElementIds.map(id => {
            const el = elements.find(e => e.id === id);
            const count = comments.filter(c => c.entity_id === id && !c.parent_id).length;
            return (
              <button key={id} onClick={() => onSelectElement(id)}
                className="w-full text-left px-2 py-1.5 rounded text-xs text-surface-400 hover:text-white hover:bg-surface-900/5 flex items-center gap-2 mb-0.5">
                <span className="text-[11px] text-surface-400 font-medium uppercase shrink-0">{ELEMENT_LABELS[el?.element_type || 'action']}</span>
                <span className="truncate flex-1">{el?.content || 'Empty'}</span>
                <span className="text-[11px] bg-brand-500/20 text-brand-500 px-1.5 py-0.5 rounded-full shrink-0">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected element context */}
      {selectedElement && (
        <div className="border-b border-surface-800 px-4 py-3">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] text-surface-500 uppercase font-medium tracking-[0.04em]">{ELEMENT_LABELS[selectedElement.element_type]}</span>
            <button onClick={() => onSelectElement('')} className="text-[11px] text-surface-500 hover:text-white ml-auto">
              ← All comments
            </button>
          </div>
          <p className={cn('text-sm line-clamp-3', darkMode ? 'text-surface-300' : 'text-white/60')}>
            {selectedElement.content || <span className="italic text-surface-500">Empty element</span>}
          </p>
        </div>
      )}

      {/* Comments thread */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {elementId ? (
          rootComments.length === 0 ? (
            <p className="text-sm text-surface-500 text-center py-8">No comments on this element yet</p>
          ) : (
            rootComments.map(c => <MiniThread key={c.id} comment={c} depth={0} />)
          )
        ) : (
          <div className="text-center py-8">
            <svg className="w-8 h-8 text-surface-500 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" /></svg>
            <p className="text-sm text-surface-500">Click the comment icon on any script element to start a thread</p>
            {commentedElementIds.length > 0 && (
              <p className="text-xs text-surface-500 mt-2">
                {commentedElementIds.length} element{commentedElementIds.length !== 1 ? 's' : ''} with comments
              </p>
            )}
          </div>
        )}
      </div>

      {/* New comment form */}
      {elementId && (
        <div className="border-t border-surface-800 px-4 py-3">
          <textarea
            value={newCommentText}
            onChange={(e) => setNewCommentText(e.target.value)}
            placeholder="Add a comment..."
            rows={2}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-white placeholder:text-surface-500 focus:border-brand-500 focus:outline-none resize-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                onPost(elementId);
              }
            }}
          />
          <div className="flex items-center justify-between mt-2">
            <select value={newCommentType} onChange={(e) => setNewCommentType(e.target.value as CommentType)}
              className="rounded-lg border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-white" aria-label="Comment type">
              <option value="note">Note</option>
              <option value="suggestion">Suggestion</option>
              <option value="issue">Issue</option>
            </select>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-surface-500">⌘↵</span>
              <Button size="sm" onClick={() => onPost(elementId)} loading={posting} disabled={!newCommentText.trim()}>
                Post
              </Button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

// SCRIPT MINIMAP — proportional overview with sequence bands,
// scene ticks, act dividers, and a draggable viewport indicator
const ScriptMinimap = memo(function ScriptMinimap({
  elements,
  scrollEl,
  showLabels,
  showColors,
  darkMode,
}: {
  elements: ScriptElement[];
  scrollEl: React.RefObject<HTMLDivElement>;
  showLabels: boolean;
  showColors: boolean;
  darkMode: boolean;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [scrollFrac, setScrollFrac] = useState(0);
  const [viewFrac, setViewFrac] = useState(1);
  // Actual element top positions as a fraction of scrollHeight (same coordinate
  // system as the viewport bar). Falls back to linear (i/total) when not yet measured.
  const [elFracs, setElFracs] = useState<number[]>([]);

  useEffect(() => {
    const el = scrollEl.current;
    if (!el) return;
    const update = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      const maxScroll = scrollHeight - clientHeight;
      setScrollFrac(maxScroll > 0 ? scrollTop / maxScroll : 0);
      setViewFrac(scrollHeight > 0 ? clientHeight / scrollHeight : 1);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', update); ro.disconnect(); };
  }, [scrollEl]);

  // Measure each element's actual vertical position (as fraction of scrollHeight)
  // so colour bands align with the scroll-based viewport indicator.
  useEffect(() => {
    const sc = scrollEl.current;
    if (!sc) return;
    const measure = () => {
      const sh = sc.scrollHeight;
      if (sh <= 0) return;
      const scTop = sc.getBoundingClientRect().top;
      const fracs = elements.map((el) => {
        const dom = document.getElementById(`el-${el.id}`);
        if (!dom) return -1;
        return Math.max(0, (dom.getBoundingClientRect().top - scTop + sc.scrollTop) / sh);
      });
      setElFracs(fracs);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(sc);
    return () => { ro.disconnect(); };
  }, [elements, scrollEl]);

  // Returns the real scroll-fraction for element at index i, falling back to linear.
  const getElFrac = (i: number): number => {
    const f = elFracs[i];
    return (f !== undefined && f >= 0) ? f : i / total;
  };

  const total = Math.max(elements.length, 1);

  // Build sequence spans from sequence → sequence_end pairs
  // Only include sequences that have an explicit color set
  const sequences: { start: number; end: number; color: string; name: string }[] = [];
  const seqStack: { idx: number; color: string; name: string }[] = [];
  elements.forEach((el, i) => {
    if (el.element_type === 'sequence') {
      seqStack.push({ idx: i, color: (el.metadata?.color as string) || '', name: el.content || 'Sequence' });
    } else if (el.element_type === 'sequence_end' && seqStack.length > 0) {
      const top = seqStack.pop()!;
      if (top.color) sequences.push({ start: top.idx, color: top.color, name: top.name, end: i });
    }
  });
  // Any unclosed sequences with color run to end of script
  seqStack.forEach((sq) => { if (sq.color) sequences.push({ start: sq.idx, color: sq.color, name: sq.name, end: total - 1 }); });

  // Build act color bands — each colored act spans until the next act element or end
  const actBands: { start: number; end: number; color: string }[] = [];
  let acBandStart = -1;
  let acBandColor = '';
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.element_type === 'act') {
      if (acBandStart >= 0 && acBandColor) actBands.push({ start: acBandStart, end: i - 1, color: acBandColor });
      const c = el.metadata?.color as string | undefined;
      if (c) { acBandStart = i; acBandColor = c; } else { acBandStart = -1; acBandColor = ''; }
    }
  }
  if (acBandStart >= 0 && acBandColor) actBands.push({ start: acBandStart, end: total - 1, color: acBandColor });

  // Build scene color bands: each colored scene heading spans until the next scene heading
  const sceneBands: { start: number; end: number; color: string }[] = [];
  let scBandStart = -1;
  let scBandColor = '';
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.element_type === 'scene_heading') {
      if (scBandStart >= 0 && scBandColor) {
        sceneBands.push({ start: scBandStart, end: i - 1, color: scBandColor });
      }
      const c = el.metadata?.color as string | undefined;
      if (c) { scBandStart = i; scBandColor = c; }
      else { scBandStart = -1; scBandColor = ''; }
    }
  }
  if (scBandStart >= 0 && scBandColor) {
    sceneBands.push({ start: scBandStart, end: total - 1, color: scBandColor });
  }

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const sc = scrollEl.current;
    const bar = barRef.current;
    if (!sc || !bar) return;
    const { left, width } = bar.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - left) / width));
    sc.scrollTop = frac * (sc.scrollHeight - sc.clientHeight);
  };

  const handleDragStart = (startE: React.MouseEvent<HTMLDivElement>) => {
    startE.preventDefault();
    startE.stopPropagation();
    const sc = scrollEl.current;
    const bar = barRef.current;
    if (!sc || !bar) return;
    const move = (e: MouseEvent) => {
      const { left, width } = bar.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - left) / width));
      sc.scrollTop = frac * (sc.scrollHeight - sc.clientHeight);
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const vpW = Math.max(2, viewFrac * 100);
  const vpL = scrollFrac * (100 - vpW);

  return (
    <div
      ref={barRef}
      className={cn('relative h-9 select-none cursor-pointer shrink-0 no-print transition-[width] duration-200',
        darkMode ? 'bg-surface-950/90 border-t border-surface-800/60' : 'bg-gray-100/90 border-t border-gray-200/60')}
      onClick={handleClick}
      title="Script minimap — click or drag to navigate"
    >
      {/* Subtle inner gradient overlay for depth */}
      <div className="absolute inset-0 pointer-events-none"
        style={{ background: `linear-gradient(to bottom, transparent 60%, ${darkMode ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.03)'})` }} />

      {/* Colour bands — dynamic vertical fill with better visual hierarchy */}
      {showColors && (() => {
        const bpSet = new Set<number>([0, total]);
        actBands.forEach(b => { bpSet.add(b.start); bpSet.add(b.end + 1); });
        sequences.forEach(s => { bpSet.add(s.start); bpSet.add(s.end + 1); });
        sceneBands.forEach(b => { bpSet.add(b.start); bpSet.add(b.end + 1); });
        const bps = Array.from(bpSet).sort((a, b2) => a - b2);

        const rects: React.ReactNode[] = [];
        for (let si = 0; si < bps.length - 1; si++) {
          const from = bps[si];
          const to = bps[si + 1];
          const actColor = actBands.find(b => b.start <= from && b.end >= from)?.color;
          const seqColor = sequences.find(b => b.start <= from && b.end >= from)?.color;
          const sceneColor = sceneBands.find(b => b.start <= from && b.end >= from)?.color;
          const layers = [actColor, seqColor, sceneColor].filter(Boolean) as string[];
          if (!layers.length) continue;
          const left = `${getElFrac(from) * 100}%`;
          const width = `${Math.max(0.3, (getElFrac(to) - getElFrac(from)) * 100)}%`;
          layers.forEach((color, j) => {
            const opacity = j === 0 ? 0.35 : j === 1 ? 0.25 : 0.15;
            rects.push(
              <div key={`${si}-${j}`} className="absolute pointer-events-none"
                style={{
                  left, width,
                  top: `${(j / Math.max(layers.length, 1)) * 100}%`,
                  height: `${(100 / Math.max(layers.length, 1))}%`,
                  backgroundColor: color,
                  opacity,
                  transition: 'opacity 0.15s ease',
                }} />
            );
          });
        }
        return rects;
      })()}

      {/* Sequence name labels */}
      {showLabels && showColors && sequences.map((seq, i) => (
        <div key={`lbl-${i}`} className="absolute top-0 bottom-0 flex items-center px-1.5 pointer-events-none overflow-hidden"
          style={{ left: `${getElFrac(seq.start) * 100}%`, width: `${Math.max(1, (getElFrac(seq.end) - getElFrac(seq.start)) * 100)}%` }}>
          <span className={cn('text-[11px] font-semibold truncate tracking-wide', darkMode ? 'text-white/70' : 'text-black/60')}
            style={{ textShadow: darkMode ? '0 1px 2px rgba(0,0,0,0.5)' : '0 1px 0 rgba(255,255,255,0.3)' }}>
            {seq.name}
          </span>
        </div>
      ))}

      {/* Scene heading ticks */}
      {elements.map((el, i) => {
        if (el.element_type === 'scene_heading') {
          return <div key={el.id}
            className={cn('absolute top-0.5 bottom-0.5 w-[1.5px] rounded-full pointer-events-none', darkMode ? 'bg-surface-500/50' : 'bg-gray-400/50')}
            style={{ left: `${getElFrac(i) * 100}%` }}
            title={showLabels ? (el.content || '') : undefined} />;
        }
        return null;
      })}

      {/* Draggable viewport indicator */}
      <div
        className={cn('absolute top-0 bottom-0 rounded-md pointer-events-auto cursor-grab active:cursor-grabbing transition-shadow duration-150',
          darkMode
            ? 'border border-white/15 bg-white/[0.07] shadow-sm hover:shadow-md hover:bg-white/[0.10]'
            : 'border border-black/15 bg-black/[0.05] shadow-sm hover:shadow-md hover:bg-black/[0.08]')}
        style={{ left: `${vpL}%`, width: `${vpW}%` }}
        onMouseDown={handleDragStart}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Grip indicator lines */}
        <div className={cn('absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex gap-[2px] opacity-40',
          darkMode ? '' : '')}>
          <div className={cn('w-[1.5px] h-3 rounded-full', darkMode ? 'bg-white/40' : 'bg-black/30')} />
          <div className={cn('w-[1.5px] h-3 rounded-full', darkMode ? 'bg-white/40' : 'bg-black/30')} />
        </div>
      </div>
    </div>
  );
});

// LINE EDITOR — fully self-contained, reads fresh state via getState()
// No function props go through the memo boundary.

interface LineEditorProps {
  elementId: string;
  darkMode: boolean;
  characterNames: string[];
  isHighlighted: boolean;
  showPageBreak: boolean;
  pageNumber?: number | string;
  onFocused: (type: ScriptElementType) => void;
  collaborators: CollabCursor[];
  projectId: string;
  canEdit: boolean;
  displaySettings: DisplaySettings;
  characterColorMap: Record<string, number>;
  sceneNumberMap: Record<string, string>;
  comicNumberMap: Record<string, string>;
  commentCount: number;
  onComment: (elementId: string) => void;
  onSequenceSettings: (id: string) => void;
  isCollapsed?: boolean;
  onCollapseToggle?: () => void;
  isContentCreator: boolean;
  isAudioDrama: boolean;
  isStagePlay: boolean;
  isComic: boolean;
  audioFormat: string;
  audioElementCycle: ScriptElementType[];
  stagePlayElementCycle: ScriptElementType[];
  comicElementCycle: ScriptElementType[];
  characterVoices: Record<string, string>;
}

const LineEditor = memo(function LineEditor({
  elementId,
  darkMode,
  characterNames,
  isHighlighted,
  showPageBreak,
  pageNumber,
  onFocused,
  collaborators,
  projectId,
  canEdit,
  displaySettings,
  characterColorMap,
  sceneNumberMap,
  comicNumberMap,
  commentCount,
  onComment,
  onSequenceSettings,
  isCollapsed,
  onCollapseToggle,
  isContentCreator,
  isAudioDrama,
  isStagePlay,
  isComic,
  audioFormat,
  audioElementCycle,
  stagePlayElementCycle,
  comicElementCycle,
  characterVoices,
}: LineEditorProps) {
  // Subscribe to just this element via a Zustand selector — stable reference prevents re-renders
  const selectElement = useCallback(
    (s: ReturnType<typeof useScriptStore.getState>) => getElementIndex(s.elements).get(elementId),
    [elementId]
  );
  const element = useScriptStore(selectElement);

  const divRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localContentRef = useRef('');
  const skipAutoDetectRef = useRef(false);
  const isFocusedRef = useRef(false);
  // Tab-hold picker refs — use refs for keyup handler so it's never stale
  const tabPressedRef = useRef(false);
  const tabPickerOpenRef = useRef(false);
  const tabPickerIdxRef = useRef(0);

  const [showTypeMenu, setShowTypeMenu] = useState(false);
  // Narrow selectors: this component exists once per line, so subscribing to the
  // whole playback store re-rendered every line on each audio status change.
  const startPlayback = usePlaybackStore((st) => st.startPlayback);
  const playbackStatus = usePlaybackStore((st) => (st.playingElementId === elementId ? st.audioCache[elementId]?.status : undefined));
  const isPlaying = playbackStatus === 'ready';
  const isGenerating = playbackStatus === 'generating';

  const handlePlayAudio = () => {
    startPlayback(projectId, elementId, characterVoices);
  };

  useEffect(() => {
    if (isPlaying && divRef.current) {
      divRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isPlaying]);
  const [showTabPicker, setShowTabPicker] = useState(false);
  const [tabPickerIdx, setTabPickerIdx] = useState(0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [selectedSuggestion, setSelectedSuggestion] = useState(0);
  const [showLongPressMenu, setShowLongPressMenu] = useState(false);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Mount: populate DOM from element content
  useEffect(() => {
    if (divRef.current && element) {
      divRef.current.innerHTML = sanitizeContentHtml(element.content || '');
      localContentRef.current = element.content || '';
    }
  }, [elementId]); // eslint-disable-line react-hooks/exhaustive-deps

  // External content updates (other users) — only apply if not focused
  useEffect(() => {
    if (!divRef.current || !element) return;
    if (element.content !== localContentRef.current && !isFocusedRef.current) {
      divRef.current.innerHTML = sanitizeContentHtml(element.content || '');
      localContentRef.current = element.content || '';
    }
  }, [element?.content]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!element) return null;

  // Save debounced
  const save = (text: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const u = useAuthStore.getState().user;
      useScriptStore.getState().updateElement(elementId, {
        content: text,
        last_edited_by: u?.id,
        updated_at: new Date().toISOString(),
      });
    }, 400);
  };

  // Input handler
  const handleInput = () => {
    if (!divRef.current) return;
    const html = sanitizeContentHtml(divRef.current.innerHTML || '');
    const text = divRef.current.textContent || '';
    localContentRef.current = html;

    // Auto-detect type from content (use plain text) — skip in comic mode
    if (!skipAutoDetectRef.current && !isComic) {
      const trimmed = text.trimStart().toUpperCase();
      if (element.element_type !== 'scene_heading' && /^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)/.test(trimmed)) {
        useScriptStore.getState().updateElement(elementId, { element_type: 'scene_heading' });
      }
      if (element.element_type !== 'transition' && text.trim().length > 2 && /^[A-Z\s]+:$/.test(text.trim())) {
        useScriptStore.getState().updateElement(elementId, { element_type: 'transition' });
      }
    }

    // Character autocomplete (name when no paren, modifier list after '(')
    if (element.element_type === 'character' && text.length > 0) {
      const parenIdx = text.lastIndexOf('(');
      if (parenIdx !== -1) {
        const afterParen = text.slice(parenIdx);
        const modMatches = CHARACTER_MODIFIERS.filter(
          (m) => m.toLowerCase().startsWith(afterParen.toLowerCase()) && m.toLowerCase() !== afterParen.toLowerCase()
        );
        setSuggestions(modMatches);
        setSelectedSuggestion(0);
      } else {
        const upper = text.toUpperCase();
        // Strip modifiers at match time too — guards against any (CONT'D)/(V.O.)
        // variants already stored in the DB with curly vs straight apostrophes etc.
        const seen = new Set<string>();
        const matches: string[] = [];
        for (const n of characterNames) {
          const clean = n.replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (clean.startsWith(upper) && clean !== upper && !seen.has(clean)) {
            seen.add(clean);
            matches.push(clean);
            if (matches.length === 5) break;
          }
        }
        setSuggestions(matches);
        setSelectedSuggestion(0);
      }
    } else {
      if (suggestions.length > 0) setSuggestions([]);
    }

    save(html);
  };

  // Paste: strip HTML, keep plain text
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  // Check whether same character is speaking again (for auto-CONT'D)
  const checkShouldAddContd = (charName: string): boolean => {
    const els = useScriptStore.getState().elements;
    const idx = els.findIndex((e) => e.id === elementId);
    if (idx <= 0) return false;
    const nameClean = charName.replace(/\s*\(.*?\)/g, '').trim().toUpperCase();
    let foundAction = false;
    for (let j = idx - 1; j >= 0; j--) {
      const t = els[j].element_type;
      if (t === 'action' || t === 'note') { foundAction = true; continue; }
      if (t === 'dialogue' || t === 'parenthetical') { continue; }
      if (t === 'character') {
        const prevName = (els[j].content || '').replace(/\s*\(.*?\)/g, '').trim().toUpperCase();
        return foundAction && prevName === nameClean;
      }
      break;
    }
    return false;
  };

  // Apply character autocomplete
  const applySuggestion = (name: string) => {
    if (!divRef.current) return;
    let full: string;
    if (name.startsWith('(')) {
      // Modifier: replace from the last '(' in current text onwards
      const currentText = divRef.current.textContent || '';
      const parenIdx = currentText.lastIndexOf('(');
      const base = (parenIdx !== -1 ? currentText.slice(0, parenIdx) : currentText).trimEnd();
      full = base + ' ' + name;
    } else {
      // Character name — optionally append auto-CONT'D
      const shouldContd = checkShouldAddContd(name);
      full = shouldContd ? name + " (CONT'D)" : name;
    }
    divRef.current.textContent = full;
    localContentRef.current = full;
    setSuggestions([]);
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(divRef.current);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
    save(full);
  };

  // Cursor position detection
  const getCursorPosition = (): { atStart: boolean; atEnd: boolean } => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !divRef.current) return { atStart: false, atEnd: false };
    const range = sel.getRangeAt(0);

    // Check if at start
    const preRange = document.createRange();
    preRange.selectNodeContents(divRef.current);
    preRange.setEnd(range.startContainer, range.startOffset);
    const atStart = preRange.toString().length === 0;

    // Check if at end
    const postRange = document.createRange();
    postRange.selectNodeContents(divRef.current);
    postRange.setStart(range.endContainer, range.endOffset);
    const atEnd = postRange.toString().length === 0;

    return { atStart, atEnd };
  };

  // Keyboard handler (all store access via getState)
  const getActiveCycle = (): ScriptElementType[] =>
    isAudioDrama ? audioElementCycle
    : isContentCreator ? YOUTUBE_ELEMENT_CYCLE
    : isStagePlay ? stagePlayElementCycle
    : isComic ? comicElementCycle
    : ELEMENT_CYCLE;

  const commitPickerType = (idx: number) => {
    const cycle = getActiveCycle();
    const newType = cycle[idx];
    skipAutoDetectRef.current = true;
    setTimeout(() => { skipAutoDetectRef.current = false; }, 300);
    useScriptStore.getState().updateElement(elementId, { element_type: newType });
    onFocused(newType);
    tabPickerOpenRef.current = false;
    tabPressedRef.current = false;
    setShowTabPicker(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Viewers cannot edit
    if (!canEdit) return;

    // Formatting shortcuts: Cmd/Ctrl + B / I / U
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      if (e.key === 'b') { e.preventDefault(); applyTextFormatting('bold'); return; }
      if (e.key === 'i') { e.preventDefault(); applyTextFormatting('italic'); return; }
      if (e.key === 'u') { e.preventDefault(); applyTextFormatting('underline'); return; }
    }

    // Character autocomplete navigation
    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedSuggestion((p) => Math.min(p + 1, suggestions.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedSuggestion((p) => Math.max(p - 1, 0)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applySuggestion(suggestions[selectedSuggestion]); return; }
      if (e.key === 'Escape') { setSuggestions([]); return; }
    }

    // ENTER — create new element below
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();

      const store = useScriptStore.getState();
      const auth = useAuthStore.getState();
      if (!store.currentScript || !auth.user) {
        console.warn('[Enter] No script or user', { script: !!store.currentScript, user: !!auth.user });
        return;
      }

      const els = store.elements;
      const idx = els.findIndex((el) => el.id === elementId);

      // Empty character → escape to panel description (comic) or action (screenplay)
      if (element.element_type === 'character') {
        const text = divRef.current?.textContent?.trim() ?? '';
        if (text === '') {
          store.updateElement(elementId, { element_type: isComic ? 'comic_panel_description' : 'action' });
          return;
        }
      }

      // Empty panel description in comic → advance to character (start dialogue)
      if (isComic && element.element_type === 'comic_panel_description') {
        const text = divRef.current?.textContent?.trim() ?? '';
        if (text === '') {
          // Empty description with no content → go to character
          const currentOrder2 = idx >= 0 ? els[idx].sort_order : 0;
          const nextOrder2 = idx < els.length - 1 ? els[idx + 1].sort_order : currentOrder2 + 2;
          const newOrder2 = (currentOrder2 + nextOrder2) / 2;
          const newId = crypto.randomUUID();
          store.addElement({
            id: newId,
            script_id: store.currentScript.id,
            element_type: 'character',
            content: '',
            sort_order: newOrder2,
            created_by: auth.user.id,
            last_edited_by: auth.user.id,
          }).catch((err) => logger.error('Script', 'Failed to create script element:', err));
          focusElement(newId, 'start');
          return;
        }
        // Has content → create another panel description (multi-paragraph)
        const currentOrder3 = idx >= 0 ? els[idx].sort_order : 0;
        const nextOrder3 = idx < els.length - 1 ? els[idx + 1].sort_order : currentOrder3 + 2;
        const newOrder3 = (currentOrder3 + nextOrder3) / 2;
        const newId = crypto.randomUUID();
        store.addElement({
          id: newId,
          script_id: store.currentScript.id,
          element_type: 'comic_panel_description',
          content: '',
          sort_order: newOrder3,
          created_by: auth.user.id,
          last_edited_by: auth.user.id,
        }).catch((err) => logger.error('Script', 'Failed to create script element:', err));
        focusElement(newId, 'start');
        return;
      }

      // Place new element between current and next
      const currentOrder = idx >= 0 ? els[idx].sort_order : 0;
      const nextOrder = idx < els.length - 1 ? els[idx + 1].sort_order : currentOrder + 2;
      const newOrder = (currentOrder + nextOrder) / 2;

      // A short all-caps action line is a character cue (the Fountain rule):
      // "MARA" or "DR. HALE (V.O.)" + Enter becomes Character, and the next
      // line is Dialogue. Writers coming from Final Draft/WriterDuet expect
      // this; before, the name stayed Action unless they discovered Tab.
      let currentType = element.element_type;
      if (currentType === 'action' && !isComic && !isAudioDrama && !isContentCreator) {
        const cue = (divRef.current?.textContent ?? '').trim();
        if (isCharacterCue(cue)) {
          currentType = 'character';
          if (debounceRef.current) clearTimeout(debounceRef.current);
          store.updateElement(elementId, { element_type: 'character', content: cue, last_edited_by: auth.user.id });
        }
      }

      // Comic: character → comic_dialogue; otherwise use getNextElementType
      let nextType: ScriptElementType;
      if (isComic && currentType === 'character') {
        nextType = 'comic_dialogue';
      } else if (isAudioDrama) {
        nextType = getAudioNextElementType(currentType, audioFormat);
      } else {
        nextType = getNextElementType(currentType);
      }

      // Focus the new line as soon as it renders — not after it's persisted —
      // so keystrokes typed right after Enter land in it.
      const newId = crypto.randomUUID();
      store.addElement({
        id: newId,
        script_id: store.currentScript.id,
        element_type: nextType,
        content: '',
        sort_order: newOrder,
        created_by: auth.user.id,
        last_edited_by: auth.user.id,
      }).catch((err) => logger.error('Script', 'Failed to create script element:', err));
      focusElement(newId, 'start');
      return;
    }

    // TAB — tap to cycle, hold to open picker
    if (e.key === 'Tab') {
      e.preventDefault();
      // Autocomplete overrides: apply suggestion (no picker)
      if (suggestions.length > 0) {
        applySuggestion(suggestions[selectedSuggestion]);
        return;
      }
      const cycle = getActiveCycle();
      if (e.repeat) {
        // Held down — open the picker if not already open (no auto-advance)
        if (!tabPickerOpenRef.current) {
          const ci = Math.max(0, cycle.indexOf(element.element_type));
          tabPickerIdxRef.current = ci;
          setTabPickerIdx(ci);
          tabPickerOpenRef.current = true;
          setShowTabPicker(true);
        }
        // Do nothing on repeated holds — user uses arrows/mouse to navigate
      } else {
        // First press — mark it; cycle will happen on keyup if no hold
        tabPressedRef.current = true;
        skipAutoDetectRef.current = true;
        setTimeout(() => { skipAutoDetectRef.current = false; }, 300);
      }
      return;
    }

    // ARROW KEYS while Tab-picker is open
    if (tabPickerOpenRef.current) {
      const cycle = getActiveCycle();
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const ni = (tabPickerIdxRef.current + 1) % cycle.length;
        tabPickerIdxRef.current = ni;
        setTabPickerIdx(ni);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const ni = (tabPickerIdxRef.current - 1 + cycle.length) % cycle.length;
        tabPickerIdxRef.current = ni;
        setTabPickerIdx(ni);
        return;
      }
      if (e.key === 'Escape') {
        tabPickerOpenRef.current = false;
        tabPressedRef.current = false;
        setShowTabPicker(false);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        commitPickerType(tabPickerIdxRef.current);
        return;
      }
    }

    // BACKSPACE on empty — delete element
    if (e.key === 'Backspace') {
      const text = divRef.current?.textContent || '';
      if (text === '') {
        const els = useScriptStore.getState().elements;
        if (els.length > 1) {
          e.preventDefault();
          const idx = els.findIndex((el) => el.id === elementId);
          const prevId = idx > 0 ? els[idx - 1].id : null;
          useScriptStore.getState().deleteElement(elementId);
          if (prevId) focusElement(prevId, 'end');
        }
        return;
      }
    }

    // ARROW UP at start — focus previous element
    if (e.key === 'ArrowUp') {
      const { atStart } = getCursorPosition();
      if (atStart) {
        const els = useScriptStore.getState().elements;
        const idx = els.findIndex((el) => el.id === elementId);
        if (idx > 0) {
          e.preventDefault();
          focusElement(els[idx - 1].id, 'end');
        }
        return;
      }
    }

    // ARROW DOWN at end — focus next element
    if (e.key === 'ArrowDown') {
      const { atEnd } = getCursorPosition();
      if (atEnd) {
        const els = useScriptStore.getState().elements;
        const idx = els.findIndex((el) => el.id === elementId);
        if (idx < els.length - 1) {
          e.preventDefault();
          focusElement(els[idx + 1].id, 'start');
        }
        return;
      }
    }

    // ARROW LEFT at start — end of previous element
    if (e.key === 'ArrowLeft' && !e.shiftKey) {
      const { atStart } = getCursorPosition();
      if (atStart) {
        const els = useScriptStore.getState().elements;
        const idx = els.findIndex((el) => el.id === elementId);
        if (idx > 0) {
          e.preventDefault();
          focusElement(els[idx - 1].id, 'end');
        }
        return;
      }
    }

    // ARROW RIGHT at end — start of next element
    if (e.key === 'ArrowRight' && !e.shiftKey) {
      const { atEnd } = getCursorPosition();
      if (atEnd) {
        const els = useScriptStore.getState().elements;
        const idx = els.findIndex((el) => el.id === elementId);
        if (idx < els.length - 1) {
          e.preventDefault();
          focusElement(els[idx + 1].id, 'start');
        }
        return;
      }
    }
  };

  // keyup — commits single-tap Tab cycle or picker selection
  const handleKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    if (tabPickerOpenRef.current) {
      // Releasing Tab while picker is open → commit highlighted type
      commitPickerType(tabPickerIdxRef.current);
    } else if (tabPressedRef.current) {
      // Short tap without hold → cycle to next (or prev with Shift)
      const cycle = getActiveCycle();
      const ci = cycle.indexOf(element.element_type);
      if (ci >= 0) {
        const ni = e.shiftKey
          ? (ci - 1 + cycle.length) % cycle.length
          : (ci + 1) % cycle.length;
        skipAutoDetectRef.current = true;
        setTimeout(() => { skipAutoDetectRef.current = false; }, 300);
        useScriptStore.getState().updateElement(elementId, { element_type: cycle[ni] });
        onFocused(cycle[ni]);
      }
      tabPressedRef.current = false;
    }
  };

  // Broadcast focus to presence channel
  const broadcastFocus = (elId: string | null) => {
    const auth = useAuthStore.getState();
    if (!auth.user) return;
    const supabase = createClient();
    const ch = supabase.channel(`presence-${projectId}`);
    try {
      ch.track({
        user_id: auth.user.id,
        project_id: projectId,
        current_page: 'script',
        is_online: true,
        last_seen: new Date().toISOString(),
        full_name: auth.user.full_name || auth.user.email || '',
        email: auth.user.email || '',
        avatar_url: auth.user.avatar_url || '',
        focused_element_id: elId,
      });
    } catch {}
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    onFocused(element.element_type);
    broadcastFocus(elementId);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    broadcastFocus(null);
  };

  const revisionBg = (displaySettings.showRevisionColors && element.is_revised && element.revision_color && element.revision_color !== 'white')
    ? REVISION_COLOR_HEX[element.revision_color] : undefined;

  // Character highlight color — for character and their dialogue/parenthetical lines
  const charColorIdx = (() => {
    if (!displaySettings.showCharacterHighlights) return -1;
    if (element.element_type === 'character') {
      const name = (element.content || '').trim().toUpperCase().replace(/\s*\([^)]*\)\s*$/, '').trim();
      return characterColorMap[name] ?? -1;
    }
    // For dialogue/parenthetical: find the nearest preceding character element
    if (element.element_type === 'dialogue' || element.element_type === 'parenthetical') {
      const els = useScriptStore.getState().elements;
      const idx = els.findIndex((e) => e.id === element.id);
      for (let j = idx - 1; j >= 0; j--) {
        if (els[j].element_type === 'character') {
          const name = (els[j].content || '').trim().toUpperCase().replace(/\s*\([^)]*\)\s*$/, '').trim();
          return characterColorMap[name] ?? -1;
        }
        if (els[j].element_type !== 'dialogue' && els[j].element_type !== 'parenthetical') break;
      }
    }
    return -1;
  })();

  // Hide notes if display settings say so
  if (!displaySettings.showNotes && element.element_type === 'note') return null;

  // For audio cue elements, we rely entirely on the CSS class for color/centering/underline.
  // Only act_break gets a subtle amber background on the line wrapper (not a cue, it's a break).
  const CUE_TYPES: ScriptElementType[] = ['sfx_cue', 'music_cue', 'ambience_cue', 'sound_cue'];
  const isCueElement = isAudioDrama && CUE_TYPES.includes(element.element_type);
  const isActBreak   = isAudioDrama && element.element_type === 'act_break';

  const audioCueBg = (() => {
    if (!isAudioDrama || isCueElement) return '';
    if (isActBreak) return 'bg-amber-500/10';
    return '';
  })();

  const audioCueBorderStyle: React.CSSProperties = (() => {
    if (!isAudioDrama || isCueElement || collaborators.length > 0 || charColorIdx >= 0) return {};
    if (isActBreak) return { borderLeft: '3px solid #fbbf24', paddingLeft: '8px' };
    return {};
  })();

  return (
    <>
      {showPageBreak && (
        displaySettings.pageSplitGap
          ? <div style={{
                marginLeft: 'calc(-1.5in)',
                marginRight: 'calc(-1in)',
                marginTop: '3rem',
                marginBottom: '3rem',
              }}>
              <div style={{
                height: '3.5rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                paddingRight: '1rem',
                background: darkMode ? '#07070e' : '#b0b5bf',
              }}>
                <span style={{ fontSize: 9, color: darkMode ? '#1e1e30' : '#8a909a', userSelect: 'none', letterSpacing: '0.06em' }}>Page {pageNumber}</span>
              </div>
            </div>
          : <div className="relative" style={{ marginTop: '1rem', marginBottom: '1rem' }}>
              <div className={cn('border-t border-dashed', darkMode ? 'border-surface-700' : 'border-gray-200')} />
              <span className={cn('absolute right-0 -top-2.5 text-[11px] px-1', darkMode ? 'text-surface-500' : 'text-gray-300')}>Page {pageNumber}</span>
            </div>
      )}
      <div
        data-etype={element.element_type}
        className={cn('sp-line group relative',
          isHighlighted && (darkMode ? 'bg-yellow-500/20' : 'bg-yellow-100'),
          isPlaying && (darkMode ? 'bg-brand-500/20 ring-1 ring-brand-500/30' : 'bg-brand-500/10 ring-1 ring-brand-500/30'),
          element.is_omitted && 'opacity-40 line-through',
          collaborators.length > 0 && COLLAB_COLORS[collaborators[0].colorIdx].bg,
          charColorIdx >= 0 && CHARACTER_COLORS[charColorIdx].bg,
          audioCueBg,
        )}
        style={{
          ...(revisionBg ? { backgroundColor: revisionBg + '40' } : {}),
          ...(collaborators.length > 0 ? { borderLeft: `3px solid ${COLLAB_COLORS[collaborators[0].colorIdx].hex}`, paddingLeft: '8px' } : {}),
          ...(charColorIdx >= 0 && collaborators.length === 0 ? { borderLeft: `3px solid ${CHARACTER_COLORS[charColorIdx].hex}`, paddingLeft: '8px' } : {}),
          ...audioCueBorderStyle,
          fontSize: `${displaySettings.fontSize}pt`,
          ...(element.element_type === 'scene_heading' ? { paddingTop: '24pt' } : {}),
          ...(element.element_type === 'scene_heading' && (element.metadata?.color as string)
            ? { color: element.metadata!.color as string }
            : {}),
        }}
      >
        {/* Scene number badge */}
        {displaySettings.showSceneNumbers && element.element_type === 'scene_heading' && sceneNumberMap[element.id] && (
          <div className="absolute -left-10 top-1/2 -translate-y-1/2 flex items-center justify-center">
            <span className={cn('text-[11px] font-bold tabular-nums', darkMode ? 'text-surface-500' : 'text-gray-400')}>
              {sceneNumberMap[element.id]}
            </span>
          </div>
        )}
        {/* Comic page/panel number badge */}
        {isComic && comicNumberMap[element.id] && (
          <div className="absolute -left-10 top-1/2 -translate-y-1/2 flex items-center justify-center">
            <span className="text-[11px] font-bold tabular-nums text-surface-500">
              {comicNumberMap[element.id]}
            </span>
          </div>
        )}
        {/* Collaborator labels */}
        {collaborators.length > 0 && (
          <div className="absolute -top-4 left-0 flex gap-1 z-10">
            {collaborators.map((c) => (
              <span key={c.userId} className={cn('px-1.5 py-0 rounded-t text-[11px] font-medium', COLLAB_COLORS[c.colorIdx].text)} style={{ backgroundColor: COLLAB_COLORS[c.colorIdx].hex + '30' }}>
                {c.name}
              </span>
            ))}
          </div>
        )}
        {/* Gutter — shown on hover */}
        <div className="sp-gutter" style={element.element_type === 'scene_heading' ? { top: '24pt' } : undefined}>
          <button onClick={() => setShowTypeMenu(!showTypeMenu)}
            className="px-1.5 py-0.5 rounded text-[11px] font-medium text-surface-400 hover:bg-surface-700 whitespace-nowrap">
            {ELEMENT_LABELS[element.element_type]}
          </button>
          {element.element_type === 'sequence' && (
            <>
              <button
                onClick={() => onCollapseToggle?.()}
                title={isCollapsed ? 'Expand sequence' : 'Collapse sequence'}
                className="w-4 h-4 flex items-center justify-center text-surface-400 hover:text-surface-200 transition-colors shrink-0"
              >
                <svg className={cn('w-3 h-3 transition-transform', isCollapsed ? '-rotate-90' : '')} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
              </button>
              <button
                onClick={() => onSequenceSettings(elementId)}
                title="Set sequence colour"
                className={cn(
                  'w-4 h-4 rounded-md border transition-colors shrink-0',
                  (element.metadata?.color as string)
                    ? 'border-surface-600 hover:border-surface-300'
                    : 'border-surface-500 border-dashed hover:border-surface-300'
                )}
                style={{ background: (element.metadata?.color as string) || 'transparent' }}
              />
            </>
          )}
          {element.element_type === 'act' && (
            <button
              onClick={() => onSequenceSettings(elementId)}
              title="Set act colour"
              className={cn(
                'w-4 h-4 rounded-md border transition-colors shrink-0',
                (element.metadata?.color as string)
                  ? 'border-surface-600 hover:border-surface-300'
                  : 'border-surface-500 border-dashed hover:border-surface-300'
              )}
              style={{ background: (element.metadata?.color as string) || 'transparent' }}
            />
          )}
          {element.element_type === 'scene_heading' && (
            <button
              onClick={() => onSequenceSettings(elementId)}
              title="Set scene colour"
              className={cn(
                'w-4 h-4 rounded-full border transition-colors shrink-0',
                (element.metadata?.color as string)
                  ? 'border-surface-600 hover:border-surface-300'
                  : 'border-surface-500 border-dashed hover:border-surface-300'
              )}
              style={(element.metadata?.color as string) ? { background: element.metadata!.color as string } : {}}
            />
          )}
          {element.element_type === 'character' && (
            <Link
              href={`/projects/${projectId}/characters`}
              onClick={(e) => e.stopPropagation()}
              className="w-4 h-4 flex items-center justify-center text-surface-400 hover:text-brand-500 transition-colors shrink-0"
              title="Manage characters"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
            </Link>
          )}
        </div>

        {/* Play Audio Button for Dialogue — visible only to admins */}
        {element.element_type === 'dialogue' && canEdit && (
          <button
            onClick={(e) => { e.stopPropagation(); handlePlayAudio(); }}
            disabled={isPlaying || isGenerating}
            className={cn(
              'absolute -left-10 top-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded-full transition-colors',
              (isPlaying || isGenerating)
                ? 'text-brand-500 bg-brand-500/15 opacity-100'
                : 'text-surface-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 hover:bg-brand-500 hover:text-white'
            )}
            title="Generate & Play AI Voice"
          >
            {isGenerating ? (
              <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
            ) : isPlaying ? (
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
            ) : (
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
            )}
          </button>
        )}

        {/* Comment button — right side */}
        <button
          onClick={(e) => { e.stopPropagation(); onComment(elementId); }}
          className={cn(
            'absolute -right-8 top-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded-full transition-colors',
            commentCount > 0
              ? 'text-brand-500 bg-brand-500/15 opacity-100'
              : 'text-surface-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 hover:bg-surface-700 hover:text-white'
          )}
          title={commentCount > 0 ? `${commentCount} comment${commentCount !== 1 ? 's' : ''}` : 'Add comment'}
          aria-label={commentCount > 0 ? `${commentCount} comments on this element` : 'Add comment'}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" /></svg>
          {commentCount > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-brand-500 text-[11px] font-bold text-white flex items-center justify-center">
              {commentCount > 9 ? '9+' : commentCount}
            </span>
          )}
        </button>

        {/* Mobile element type badge (since gutter is hidden) */}
        <div className="lg:hidden absolute -left-1 top-0 z-10">
          <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-medium uppercase tracking-[0.04em] bg-surface-800/80 text-surface-500 border border-surface-700/50">
            {ELEMENT_LABELS[element.element_type]?.slice(0, 4)}
          </span>
        </div>

        {/* Tab-hold type picker — floats above the element */}
        {showTabPicker && (
          <div
            className="absolute left-0 z-40 flex items-center gap-1 flex-wrap bg-surface-800/95 border border-surface-600 rounded-xl shadow-2xl px-2 py-1.5 no-print"
            style={{ bottom: 'calc(100% + 6px)' }}
            onMouseDown={(ev) => ev.preventDefault()} // don't steal focus
          >
            <span className="text-[11px] text-surface-500 mr-0.5 whitespace-nowrap select-none">Type:</span>
            {getActiveCycle().map((type, i) => (
              <button
                key={type}
                onMouseEnter={() => { tabPickerIdxRef.current = i; setTabPickerIdx(i); }}
                onMouseDown={(ev) => { ev.preventDefault(); commitPickerType(i); }}
                className={cn(
                  'px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors select-none',
                  i === tabPickerIdx
                    ? 'bg-brand-600 text-white ring-1 ring-brand-500/50'
                    : 'text-surface-400 hover:text-white hover:bg-surface-700',
                )}
              >
                {ELEMENT_LABELS[type]}
              </button>
            ))}
            <span className="text-[11px] text-surface-500 ml-1 whitespace-nowrap select-none">↵ / release Tab</span>
          </div>
        )}

        {showTypeMenu && (
          <div className="absolute -left-24 top-6 z-[9999] rounded-xl py-1.5" style={{ minWidth: 150, backgroundColor: '#252542', border: '1px solid rgba(255,255,255,0.13)', boxShadow: '0 32px 80px rgba(0,0,0,0.8), 0 4px 20px rgba(0,0,0,0.5)' }}>
            {(isAudioDrama ? audioElementCycle : isContentCreator ? YOUTUBE_ELEMENT_CYCLE : isStagePlay ? stagePlayElementCycle : isComic ? comicElementCycle : ELEMENT_CYCLE).map((type) => (
              <button key={type} onClick={() => {
                useScriptStore.getState().updateElement(elementId, { element_type: type });
                setShowTypeMenu(false);
              }} className={cn('w-full text-left px-3 py-1.5 text-[12px] transition-colors',
                element.element_type === type ? 'text-brand-500 font-medium' : 'text-surface-300 hover:text-white'
              )}
                onMouseEnter={(e) => { if (element.element_type !== type) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.06)'; }}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '')}
              >{ELEMENT_LABELS[type]}</button>
            ))}
          </div>
        )}

        {/* Editable element */}
        <div
          ref={divRef}
          id={`el-${elementId}`}
          contentEditable={canEdit}
          suppressContentEditableWarning
          spellCheck
          className={cn('sp-element', getElementClass(element.element_type, isAudioDrama, isComic))}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPaste={handlePaste}
          onTouchStart={() => {
            if (!canEdit) return;
            longPressTimerRef.current = setTimeout(() => {
              setShowLongPressMenu(true);
            }, 500);
          }}
          onTouchMove={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          onTouchEnd={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          data-placeholder={getElementPlaceholder(element.element_type, isContentCreator)}
          style={(element.element_type === 'sequence' && element.metadata?.color)
            ? { color: element.metadata.color as string }
            : undefined}
        />

        {/* Autocomplete dropdown */}
        {suggestions.length > 0 && (
          <div className="absolute z-30 mt-0.5 bg-surface-800 border border-surface-600 rounded-lg shadow-xl py-1 min-w-[180px]" style={{ left: '2.2in' }}>
            {suggestions.map((name, i) => (
              <button key={i} onMouseDown={(ev) => { ev.preventDefault(); applySuggestion(name); }}
                className={cn('w-full text-left px-3 py-1.5 text-xs font-mono',
                  i === selectedSuggestion ? 'bg-brand-600/30 text-brand-400' : 'text-surface-300 hover:bg-surface-700'
                )}>{name}</button>
            ))}
          </div>
        )}

        {/* Long-press context menu (mobile/tablet) */}
        {showLongPressMenu && (
          <div className="lg:hidden fixed inset-0 z-[60]" onClick={() => setShowLongPressMenu(false)}>
            <div className="absolute inset-0 bg-black/40" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-64 bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-3 py-2 border-b border-surface-800">
                <p className="text-[11px] text-surface-500 uppercase tracking-[0.04em]">Change type</p>
              </div>
              <div className="p-1.5 max-h-[50vh] overflow-y-auto">
                {(isAudioDrama ? audioElementCycle : isContentCreator ? YOUTUBE_ELEMENT_CYCLE : isStagePlay ? stagePlayElementCycle : isComic ? comicElementCycle : ELEMENT_CYCLE).map((type) => (
                  <button key={type} onClick={() => {
                    haptic();
                    useScriptStore.getState().updateElement(elementId, { element_type: type });
                    setShowLongPressMenu(false);
                  }} className={cn('w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors min-h-[44px] flex items-center',
                    element.element_type === type ? 'bg-brand-500/15 text-brand-500 font-medium' : 'text-surface-300 active:bg-surface-800'
                  )}>
                    {ELEMENT_LABELS[type]}
                    {element.element_type === type && <span className="ml-auto text-brand-500 text-xs">Current</span>}
                  </button>
                ))}
              </div>
              <div className="border-t border-surface-800 p-1.5">
                <button onClick={() => {
                  onComment(elementId);
                  setShowLongPressMenu(false);
                }} className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-surface-300 active:bg-surface-800 min-h-[44px] flex items-center">
                  Add Comment
                </button>
                <button onClick={() => {
                  if (confirm('Delete this element?')) {
                    useScriptStore.getState().deleteElement(elementId);
                  }
                  setShowLongPressMenu(false);
                }} className="w-full text-left px-3 py-2.5 rounded-lg text-sm text-red-400 active:bg-red-500/10 min-h-[44px] flex items-center">
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}, (prev, next) => {
  // Only re-render if these shallow values change
  return prev.elementId === next.elementId
    && prev.darkMode === next.darkMode
    && prev.isHighlighted === next.isHighlighted
    && prev.showPageBreak === next.showPageBreak
    && prev.pageNumber === next.pageNumber
    && prev.characterNames === next.characterNames
    && prev.collaborators === next.collaborators
    && prev.projectId === next.projectId
    && prev.canEdit === next.canEdit
    && prev.displaySettings === next.displaySettings
    && prev.characterColorMap === next.characterColorMap
    // Maps are rebuilt on every edit; only this line's entry matters.
    && prev.sceneNumberMap[prev.elementId] === next.sceneNumberMap[next.elementId]
    && prev.comicNumberMap[prev.elementId] === next.comicNumberMap[next.elementId]
    && prev.characterVoices === next.characterVoices
    && prev.commentCount === next.commentCount
    && prev.isContentCreator === next.isContentCreator
    && prev.isAudioDrama === next.isAudioDrama
    && prev.isComic === next.isComic
    && prev.audioFormat === next.audioFormat
    && prev.audioElementCycle === next.audioElementCycle
    && prev.comicElementCycle === next.comicElementCycle;
  // Note: element content changes are handled by the Zustand selector
  // inside the component, not through props. onFocused and onComment
  // are intentionally excluded — they're stable parent callbacks.
});

// Title Page — Inline-editable field

function TitlePageField({
  value,
  placeholder,
  className,
  onSave,
}: {
  value: string;
  placeholder?: string;
  className?: string;
  onSave: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  useEffect(() => { setLocal(value); }, [value]);
  return (
    <input
      type="text"
      value={local}
      placeholder={placeholder}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => { if (local !== value) onSave(local); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={cn(
        'bg-transparent border-none outline-none w-full cursor-text',
        'rounded-md px-1 -mx-1',
        'hover:bg-black/5 focus:bg-black/5',
        'transition-colors duration-100',
        className,
      )}
      style={{ font: 'inherit' }}
    />
  );
}

// Title Page — Logo upload zone

function TitlePageLogoZone({
  url,
  label,
  field,
  projectId,
  darkMode,
  onSave,
  small = false,
}: {
  url?: string;
  label: string;
  field: 'project_logo_url' | 'company_logo_url';
  projectId: string;
  darkMode?: boolean;
  onSave: (field: keyof TitlePageData, value: string) => void;
  small?: boolean;
}) {
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) { toast.warning('Image must be less than 5 MB'); return; }
    setUploading(true);
    try {
      const supabase = createClient();
      const ext = (file.name.split('.').pop() ?? 'png').toLowerCase();
      const path = `${projectId}/tp-${field}.${ext}`;
      const { error } = await supabase.storage
        .from('project-covers')
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) {
        console.error('Logo upload error:', error.message);
        toast.error('Upload failed: ' + error.message);
      } else {
        const { data: urlData } = supabase.storage.from('project-covers').getPublicUrl(path);
        onSave(field, urlData.publicUrl);
      }
    } catch (err) {
      console.error('Logo upload exception:', err);
      toast.error('Upload failed — check console for details');
    } finally {
      setUploading(false);
    }
  };

  if (url) {
    return (
      <div className="relative group inline-block">
        <img
          src={url}
          alt={label}
          className={cn('object-contain rounded', small ? 'h-8 max-w-[120px]' : 'h-16 max-w-[220px]')}
        />
        <button
          onClick={() => onSave(field, '')}
          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[11px] font-bold leading-none"
          title="Remove"
        >×</button>
        <label
          className="absolute inset-0 opacity-0 group-hover:opacity-100 bg-black/30 rounded flex items-center justify-center transition-opacity cursor-pointer"
          title={`Replace ${label}`}
        >
          <span className="text-[11px] text-white font-medium">Replace</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
          />
        </label>
      </div>
    );
  }

  return (
    <label className={cn(
      'border border-dashed rounded cursor-pointer select-none inline-flex items-center gap-1 transition-colors',
      small ? 'px-2 py-1 text-[11px]' : 'px-3 py-2 text-[11px]',
      darkMode
        ? 'border-surface-700 text-surface-500 hover:border-surface-500 hover:text-surface-400'
        : 'border-gray-300 text-gray-400 hover:border-gray-500 hover:text-gray-500',
    )}>
      {uploading ? 'Uploading…' : `+ ${label}`}
      <input
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
      />
    </label>
  );
}

// Title Page Modal

function TitlePageModal({ isOpen, onClose, script }: { isOpen: boolean; onClose: () => void; script: Script | null }) {
  const [data, setData] = useState<TitlePageData>(script?.title_page_data || {});
  const { setCurrentScript } = useScriptStore();
  useEffect(() => { if (script) setData(script.title_page_data || {}); }, [script]);

  const handleSave = async () => {
    if (!script) return;
    const supabase = createClient();
    await supabase.from('scripts').update({ title_page_data: data }).eq('id', script.id);
    // Update the Zustand store so exports pick up the title page immediately
    setCurrentScript({ ...script, title_page_data: data });
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Title Page" size="md">
      <div className="space-y-4">
        <p className="text-xs text-surface-500 -mt-1 mb-1">Fields are also editable directly on the title page in the document.</p>
        <Input label="Title" value={data.title || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, title: e.target.value })} />
        <Input label="Written by" value={data.author || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, author: e.target.value })} />
        <Input label="Credit" value={data.credit || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, credit: e.target.value })} placeholder="Written by / Screenplay by" />
        <Input label="Source" value={data.source || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, source: e.target.value })} placeholder="Based on..." />
        <Input label="Production Company" value={data.company_name || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, company_name: e.target.value })} />
        <Input label="Draft Date" value={data.draft_date || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, draft_date: e.target.value })} />
        <Input label="Contact" value={data.contact || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, contact: e.target.value })} />
        <Input label="Copyright" value={data.copyright || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, copyright: e.target.value })} />
        <div className="flex justify-end gap-3 pt-4">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave}>Save Title Page</Button>
        </div>
      </div>
    </Modal>
  );
}

// New Script Modal

function NewScriptModal({ isOpen, onClose, projectId, userId, onCreated }: {
  isOpen: boolean; onClose: () => void; projectId: string; userId: string; onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setLoading(true);
    const supabase = createClient();
    await supabase.from('scripts').insert({
      project_id: projectId,
      title: title.trim(),
      created_by: userId,
    });
    setLoading(false);
    setTitle('');
    onCreated();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New Script Version" size="sm">
      <form onSubmit={handleCreate} className="space-y-4">
        <Input label="Script Title" value={title} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)} placeholder="Draft 2" required autoFocus />
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={loading}>Create</Button>
        </div>
      </form>
    </Modal>
  );
}
